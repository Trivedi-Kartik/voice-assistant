import Groq from "groq-sdk";
import { addGroqTokens } from "./turnUsage.js";
import { withGroqKey } from "./groqPool.js";
import type { ToolSchema } from "./tools/schemas.js";
import { isGroqRateLimit, isRetryableToolUseFailure, isTransientGroqError, getRetryAfterSeconds, sleep } from "./groqErrors.js";

export type ChatRole = "system" | "user" | "assistant" | "tool";

export interface ChatMessage {
  role: ChatRole;
  content: string;
  tool_call_id?: string;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
}

export interface RequestedToolCall {
  id: string;
  name: string;
  args: unknown;
}

export interface LlmStepResult {
  assistantMessage: ChatMessage;
  toolCalls: RequestedToolCall[];
}

// llama-3.3-70b-versatile was decommissioned by Groq on 2026-08-16
// (console.groq.com/docs/deprecations). Of Groq's two recommended
// replacements, openai/gpt-oss-120b is the production model with confirmed
// tool/function-calling support; qwen/qwen3.6-27b is explicitly marked
// "preview — for evaluation purposes only" by Groq, with tool-calling
// support undocumented — too risky to build this app's entire tool-dispatch
// loop on. See docs/ARCHITECTURE.md "Known reliability limitation" — the
// tool_use_failed retry logic below was tuned against Llama 3.3's specific
// failure rate and needs re-verification against real usage on this model,
// not assumed to carry over unchanged.
// Karvix never switches models by itself. GROQ_CHAT_MODEL is a manual override (for example openai/gpt-oss-20b, which has its
// own daily quota when the free daily limit of the default model is used up). Unset or empty means the default.
export const DEFAULT_CHAT_MODEL = process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b";
const MODEL = DEFAULT_CHAT_MODEL;

// Without retrying, both failure modes below surfaced to users as an
// intermittent "something went wrong" on completely valid requests — see
// groqErrors.ts for why each is retryable and docs/ARCHITECTURE.md "Known
// reliability limitation" for the full story on tool_use_failed specifically.
const MAX_GENERATION_RETRIES = 6;
const RATE_LIMIT_RETRY_DELAY_MS = 1500;
// If Groq says to wait longer than this, it's a quota reset (e.g. daily token
// limit), not a momentary burst — retrying every 1.5s is pointless and just
// burns the remaining retry budget for nothing. Fail fast instead so the user
// gets an accurate wait time (see ws/session.ts) rather than a delayed generic
// failure. Confirmed via real testing: a ~10min daily-quota reset produced 6
// useless retries before this fix.
const MAX_SHORT_RATE_LIMIT_WAIT_SECONDS = 5;
const MAX_TOTAL_WAIT_MS = 8000;

// One step of the tool-calling loop: send history + tool schemas, get back either
// plain text (done) or one/more tool_calls. The caller (ws/session.ts) is
// responsible for running the loop — sending tool_call to the client, awaiting
// tool_result, appending it, and calling this again — since that round-trip has to
// cross the WebSocket to the device that actually executes tools.
async function runLlmStepWithKey(
  apiKey: string,
  messages: ChatMessage[],
  tools: ToolSchema[],
  lastKey: boolean,
  opts: {
    // Defaults to the production model; only dev tooling (the PC-agent eval) passes another one.
    model?: string;
    // The PC-agent planner recovers tool_use_failed itself (the rejected text is usually its final
    // answer), so it skips the up-to-6 slow retries the voice loop relies on.
    retryToolUseFailures?: boolean;
  } = {}
): Promise<LlmStepResult> {
  const model = opts.model ?? MODEL;
  const retryToolUse = opts.retryToolUseFailures ?? true;
  // The SDK's own retries wait for up to a minute, twice, on a rate limit and tell nobody. Retrying is done below.
  const groq = new Groq({ apiKey, maxRetries: 0, timeout: 30_000 });
  let reconnected = false;
  let waited = 0; // short waits add up, and the user hears nothing meanwhile

  let completion;
  for (let attempt = 1; ; attempt++) {
    try {
      completion = await groq.chat.completions.create({
        model,
        messages: messages as Groq.Chat.Completions.ChatCompletionMessageParam[],
        tools: tools.length ? tools : undefined,
        tool_choice: tools.length ? "auto" : undefined,
      });
      break;
    } catch (err) {
      if (isTransientGroqError(err) && !reconnected) {
        reconnected = true;
        continue;
      }
      const rateLimited = isGroqRateLimit(err);
      if (rateLimited && !lastKey) throw err; // another key can answer now
      const retryAfter = rateLimited ? getRetryAfterSeconds(err) : null;
      const isLongWait = retryAfter !== null && retryAfter > MAX_SHORT_RATE_LIMIT_WAIT_SECONDS;
      const wait = Math.max(RATE_LIMIT_RETRY_DELAY_MS, (retryAfter ?? 0) * 1000);

      if (isLongWait || (rateLimited && waited + wait > MAX_TOTAL_WAIT_MS) || attempt >= MAX_GENERATION_RETRIES || !(rateLimited || (retryToolUse && isRetryableToolUseFailure(err)))) {
        throw err;
      }
      // warn, not error: this is the expected/handled path (see comment above and
      // docs/ARCHITECTURE.md) — most of these retries succeed and the user never
      // sees a failure, so logging the full error at `error` severity here made a
      // routine, self-healing retry look like a crash. The real failure, if
      // retries are exhausted, is already logged with the full error by the
      // caller (ws/session.ts "[session] turn failed").
      console.warn(
        `[llm] retrying (attempt ${attempt}/${MAX_GENERATION_RETRIES}, reason=${rateLimited ? "rate_limited" : "tool_use_failed"})`
      );
      if (rateLimited) {
        waited += wait;
        await sleep(wait);
      }
    }
  }

  addGroqTokens(completion.usage);
  const choice = completion.choices[0];
  if (!choice?.message) {
    throw new Error("Groq returned no completion choice");
  }

  const rawToolCalls = choice.message.tool_calls ?? [];
  const toolCalls: RequestedToolCall[] = rawToolCalls.map((tc) => ({
    id: tc.id,
    name: tc.function.name,
    args: safeParseArgs(tc.function.arguments),
  }));

  return {
    assistantMessage: {
      role: "assistant",
      content: choice.message.content ?? "",
      tool_calls: rawToolCalls.map((tc) => ({
        id: tc.id,
        type: "function" as const,
        function: tc.function,
      })),
    },
    toolCalls,
  };
}

function safeParseArgs(raw: string): unknown {
  try {
    const parsed = JSON.parse(raw);
    // Zero-arg tools (read_clipboard, take_screenshot_and_describe) expect
    // {} — but the model sometimes emits literal "null" for "no arguments",
    // which JSON.parse accepts without throwing, so the catch below never
    // fires. Confirmed via real testing: this reached the client as a
    // literal `null` and failed zod's z.object({}).parse(null) downstream.
    return parsed !== null && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

// Shared-key failover (groqPool.ts): a rate-limited shared key is retried with the second shared key.
export function runLlmStep(
  apiKey: string,
  messages: ChatMessage[],
  tools: ToolSchema[],
  opts: { model?: string; retryToolUseFailures?: boolean } = {}
): Promise<LlmStepResult> {
  return withGroqKey(apiKey, (key, last) => runLlmStepWithKey(key, messages, tools, last, opts));
}
