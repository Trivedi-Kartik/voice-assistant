#!/usr/bin/env bash
# Starts fresh loopback Postgres, Redis, and a deterministic Groq HTTP fixture.
# Requires Docker, installed npm dependencies, Chrome, a Linux desktop and KOKORO_DIR.
set -euo pipefail
: "${KOKORO_DIR:?Set KOKORO_DIR to the installed Kokoro model directory}"
agent=$(cd -- "$(dirname -- "$0")/.." && pwd)
server="$agent/../server"
artifacts=$(mktemp -d /tmp/karvix-browser-e2e.XXXXXX)
db="karvix-ui-pg-$$"
cache="karvix-ui-redis-$$"
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  if test -f "$artifacts/chrome.pid"; then
    chrome_pid=$(cat "$artifacts/chrome.pid")
    if test -r "/proc/$chrome_pid/cmdline" && tr '\0' '\n' < "/proc/$chrome_pid/cmdline" | grep -Fxq -- "--user-data-dir=$artifacts/chrome"; then
      kill "$chrome_pid" 2>/dev/null || true
    fi
  fi
  docker stop "$db" "$cache" >/dev/null 2>&1 || true
  rm -rf -- "$artifacts/runtime"
}
trap cleanup EXIT
echo "Run artifacts: $artifacts"
mkdir -p "$artifacts/bin" "$artifacts/prisma" "$artifacts/runtime"
cp "$server/prisma/schema.prisma" "$artifacts/prisma/"
cp -r "$server/prisma/migrations" "$artifacts/prisma/"

docker run --rm -d --name "$db" -e POSTGRES_USER=fixture -e POSTGRES_PASSWORD=fixture -e POSTGRES_DB=karvix_test -p 127.0.0.1::5432 pgvector/pgvector:pg16 >/dev/null
docker run --rm -d --name "$cache" -p 127.0.0.1::6379 redis:7-alpine >/dev/null
export DATABASE_URL="postgresql://fixture:fixture@$(docker port "$db" 5432)/karvix_test"
export REDIS_URL="redis://$(docker port "$cache" 6379)"
export DOTENV_CONFIG_PATH=/dev/null GROQ_API_KEY=fixture-only GROQ_API_KEY_2= JWT_SECRET=fixture-only
export KARVIX_DISABLE_STOP_MODEL_DOWNLOAD=1
export BYOK_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= GOOGLE_TTS_API_KEY= SENTRY_DSN=
export PORT=18080 BIND_HOST=127.0.0.1 GROQ_BASE_URL=http://127.0.0.1:18081
export PC_TASK_DAILY_CAP=10
export UI_FIXTURE_URL="http://127.0.0.1:18081/practice/$(basename "$artifacts")"
export UI_FIXTURE_TITLE="Karvix Browser Fixture $(basename "$artifacts")"
if [[ "${UI_LIVE_FRONTEND:-0}" == "1" ]]; then
  export UI_FIXTURE_URL="https://developer.mozilla.org/en-US/docs/Web/Accessibility"
  export UI_FIXTURE_TITLE="Accessibility | MDN"
fi
export KARVIX_BROWSER_ARTIFACTS="$artifacts"
export KARVIX_CHROME=/usr/bin/google-chrome

cat > "$artifacts/bin/pgrep" <<'EOF'
#!/bin/sh
if [ "$*" = "-x chrome" ]; then exit 1; fi
exec /usr/bin/pgrep "$@"
EOF
cat > "$artifacts/bin/google-chrome" <<'EOF'
#!/bin/sh
echo "$$" > "$KARVIX_BROWSER_ARTIFACTS/chrome.pid"
exec /usr/bin/google-chrome --user-data-dir="$KARVIX_BROWSER_ARTIFACTS/chrome" --no-first-run --no-default-browser-check --disable-background-networking "$@"
EOF
chmod +x "$artifacts/bin/pgrep" "$artifacts/bin/google-chrome"

node - "$agent/test/mockShop.js" "$agent/eval/mockCrm.js" > "$artifacts/provider.log" 2>&1 <<'EOF' &
const http = require("node:http");
const url = process.env.UI_FIXTURE_URL;
const reminder = process.env.UI_WORKFLOW_NEGATIVE === "1"
  ? "In one minute, remind me to check the practice notes."
  : "Remind me in one minute to check the practice notes.";
const note = "Add bring a notebook to my practice notes.";
const cart = "Add a blue mug to my cart at the practice store.";
const order = "Place my practice store order.";
const no = "No, leave it there.";
const stop = "Stop.";
const yes = "Yes, go ahead.";
const draft = "Read my practice support case and draft a reply.";
const read = "Read the practice article aloud.";
const dark = "Turn on dark mode for this practice desktop.";
const openPage = process.env.UI_LIVE_FRONTEND === "1" ? "Open the MDN accessibility page." : "Open the practice website.";
const transcripts = ["What is two plus two?", openPage];
const workflowNegative = process.env.UI_WORKFLOW_NEGATIVE === "1";
const workflows = process.env.UI_WORKFLOW_FIXTURE === "1";
if (workflows) transcripts.push(reminder, note, ...(workflowNegative ? [] : [yes])); // V4b: the note pauses for a spoken preview, then a yes
if (workflows && !workflowNegative) {
  transcripts.push(dark, cart, order, no, order, stop);
  if (process.env.UI_CHROME_CLOSURE === "1") transcripts.push(order, yes);
  transcripts.push(order, yes, draft, read);
}
const shop = workflows && !workflowNegative ? require(process.argv[2]).start() : Promise.resolve(null);
const crm = workflows && !workflowNegative ? require(process.argv[3]).createMockCrm() : null;
let cartContainsMug = false;
const toolCall = (id, name, args) => ({ role: "assistant", content: null, tool_calls: [
  { id, type: "function", function: { name, arguments: JSON.stringify(args) } },
] });
const say = (content) => ({ role: "assistant", content });
let recordings = 0;
http.createServer(async (req, res) => {
  const store = await shop;
  if (crm?.handle(req, res)) return;
  if (req.url === "/fixture/article" && req.method === "GET") {
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end("<!doctype html><title>Practice article</title><main>The greenhouse opens at sunrise. Check the young plants near the front of the greenhouse and water any trays whose soil has dried overnight. Visit the seed library before leaving.</main>");
    return;
  }
  if (req.url === "/fixture/shop-state" && store) {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ cartContainsMug, orders: store.hits.filter((hit) => hit === "/done").length }));
    return;
  }
  if (process.env.UI_LIVE_FRONTEND !== "1" && req.url === new URL(url).pathname) {
    console.log(`Chrome requested ${url}`);
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><title>${process.env.UI_FIXTURE_TITLE}</title><main>Practice page</main>`);
    return;
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = Buffer.concat(chunks);
  let result;
  if (req.url === "/openai/v1/audio/transcriptions" && input.includes(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    const text = transcripts[recordings++];
    if (text) result = { text, duration: 2.25, segments: [{ no_speech_prob: 0 }] };
  } else if (req.url === "/openai/v1/chat/completions") {
    const { messages, tools } = JSON.parse(input.toString());
    const last = messages.at(-1);
    const offered = (name) => tools?.some((tool) => tool.function.name === name);
    const web = (id, op, args = {}) => toolCall(id, "web", { op, ...args });
    const done = (id, summary) => toolCall(id, "done", { summary });
    let message;
    if (last.role === "user" && last.content === "What is two plus two?") {
      message = say("Four.");
    } else if (last.role === "user" && last.content === openPage && offered("open_url")) {
      message = process.env.UI_BROWSER_NEGATIVE === "1" ? say(`Opened ${url}`) : toolCall("fixture-open", "open_url", { url });
    } else if (last.role === "user" && last.content === reminder && offered("set_reminder")) {
      // An exact reminder must reach the desktop without a chat request.
      if (workflowNegative) message = say("I'll remind you in one minute.");
      else console.log("Unexpected reminder reasoning call");
    } else if (last.role === "user" && last.content === note && offered("pc_task")) {
      message = workflowNegative ? say("Added the note.") : toolCall("fixture-notes-task", "pc_task", { goal: note });
    } else if (last.role === "user" && last.content.startsWith(`Goal: ${note}\n`) && offered("file")) {
      message = toolCall("fixture-notes-append", "file", { op: "write", path: "~/practice-notes.txt", mode: "append", content: "Bring a notebook" });
    } else if (last.role === "user" && store && [cart, order].includes(last.content) && offered("pc_task")) {
      message = toolCall("fixture-shop-task", "pc_task", { goal: last.content });
    } else if (last.role === "user" && crm && last.content === draft && offered("pc_task")) {
      message = toolCall("fixture-crm-task", "pc_task", { goal: draft });
    } else if (last.role === "user" && store && last.content === read && offered("pc_task")) {
      message = toolCall("fixture-read-task", "pc_task", { goal: read });
    } else if (last.role === "user" && store && last.content === dark && offered("pc_task")) {
      message = toolCall("fixture-dark-task", "pc_task", { goal: dark });
    } else if (last.role === "user" && store && offered("web")) {
      if (last.content.startsWith(`Goal: ${cart}\n`)) message = web("fixture-shop-open", "open", { url: store.base });
      if (last.content.startsWith(`Goal: ${order}\n`)) message = web("fixture-checkout-open", "open", { url: `${store.base}/checkout` });
      if (crm && last.content.startsWith(`Goal: ${draft}\n`)) message = web("fixture-crm-open", "open", { url: new URL(crm.loginPath, url).href });
      if (last.content.startsWith(`Goal: ${read}\n`)) message = web("fixture-read-open", "open", { url: new URL("/fixture/article", url).href });
      if (last.content.startsWith(`Goal: ${dark}\n`) && offered("system")) message = toolCall("fixture-dark-setting", "system", { setting: "dark_mode", value: "on" });
    } else if (last.role === "tool") {
      const result = JSON.parse(last.content);
      if (/^That step was not approved/.test(result.message)) {
        // V4a: a declined approval ends the PC task on the server, so the MAIN model (not the planner) answers.
        message = say("I left the cart there. No order was placed.");
      } else if (last.tool_call_id === "fixture-notes-append" && offered("done") && offered("fail")) {
        message = result.ok ? toolCall("fixture-notes-done", "done", { summary: result.message }) : toolCall("fixture-notes-fail", "fail", { reason: result.message });
      } else if (offered("web") && (last.tool_call_id.startsWith("fixture-shop-") || last.tool_call_id.startsWith("fixture-checkout-"))) {
        const click = (id, element) => web(id, "click", { element });
        if (last.tool_call_id === "fixture-checkout-commit" && /^The user said NO/.test(result.message)) {
          message = done("fixture-checkout-declined", "I left the cart there. No order was placed.");
        } else if (!result.ok) {
          message = toolCall("fixture-shop-fail", "fail", { reason: result.message });
        } else {
          switch (last.tool_call_id) {
            case "fixture-shop-open": message = click("fixture-shop-cookies", "Reject all"); break;
            case "fixture-shop-cookies": message = click("fixture-shop-product", "Blue Mug — $12"); break;
            case "fixture-shop-product": message = click("fixture-shop-add", "Add to cart"); break;
            case "fixture-shop-add": message = click("fixture-shop-cart", "Cart"); break;
            case "fixture-shop-cart": message = web("fixture-shop-read", "read"); break;
            case "fixture-shop-read": {
              const { text } = JSON.parse(result.data);
              cartContainsMug = /Your cart\s+Blue Mug/i.test(text);
              message = cartContainsMug ? done("fixture-shop-done", "Blue Mug is in the cart.") : toolCall("fixture-shop-empty", "fail", { reason: "The practice cart does not contain the mug." });
              break;
            }
            case "fixture-checkout-open": message = click("fixture-checkout-commit", "Place order"); break;
            case "fixture-checkout-commit": message = done("fixture-checkout-done", /Order placed!/.test(result.state) ? "Order placed." : "The practice store did not report an order."); break;
          }
        }
      } else if (last.tool_call_id === "fixture-crm-open" && offered("web")) {
        message = result.ok ? web("fixture-crm-read", "read") : toolCall("fixture-crm-fail", "fail", { reason: result.message });
      } else if (last.tool_call_id === "fixture-crm-read" && offered("done")) {
        const { text } = result.ok ? JSON.parse(result.data) : {};
        const caseCode = /^Practice case [A-F0-9]{8}$/m.exec(text)?.[0];
        message = caseCode && text.includes("Jordan asks for an updated delivery estimate.")
          ? done("fixture-crm-done", `Draft for ${caseCode}. Hi Jordan, I'll check the latest delivery estimate and get back to you.`)
          : toolCall("fixture-crm-fail", "fail", { reason: "The practice case could not be read." });
      } else if (last.tool_call_id === "fixture-read-open" && offered("web")) {
        message = result.ok ? web("fixture-read-text", "read") : toolCall("fixture-read-fail", "fail", { reason: result.message });
      } else if (last.tool_call_id === "fixture-read-text" && offered("done")) {
        const { text } = result.ok ? JSON.parse(result.data) : {};
        message = text ? done("fixture-read-done", text) : toolCall("fixture-read-fail", "fail", { reason: "There was no article text to read." });
      } else if (last.tool_call_id === "fixture-dark-setting" && offered("done")) {
        message = result.ok ? done("fixture-dark-done", result.message) : toolCall("fixture-dark-fail", "fail", { reason: result.message });
      } else if (["fixture-open", "fixture-reminder", "fixture-notes-task", "fixture-shop-task", "fixture-crm-task", "fixture-read-task", "fixture-dark-task"].includes(last.tool_call_id) ||
        (store && offered("pc_task") && messages.some((entry) => entry.role === "user" && [no, yes].includes(entry.content)))) {
        message = say(result.message);
      }
    }
    if (message) result = { choices: [{ message }], usage: { prompt_tokens: 17, completion_tokens: 5 } };
  }

  console.log(req.url, input.length, Boolean(result));
  res.writeHead(result ? 200 : 422, { "content-type": "application/json" });
  res.end(JSON.stringify(result || { error: { message: "Unexpected fixture request" } }));
}).listen(18081, "127.0.0.1");
EOF
pids+=("$!")

for attempt in {1..25}; do
  if docker exec "$db" pg_isready -U fixture -d karvix_test >/dev/null; then break; fi
  sleep 1
done
(cd "$artifacts" && "$server/node_modules/.bin/prisma" migrate deploy --schema prisma/schema.prisma)

if [[ "${UI_MEMORY_FIXTURE:-}" == 1 ]]; then
  # This trigger exists only inside the throwaway Postgres container.
  docker exec -i "$db" psql -v ON_ERROR_STOP=1 -U fixture -d karvix_test <<'SQL'
CREATE FUNCTION fixture_preferences() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO memory_facts (id,user_id,fact_text,embedding)
    VALUES (gen_random_uuid(), NEW.id, 'Prefers short morning briefings.', array_fill(0.1::real, ARRAY[384])::vector),
           (gen_random_uuid(), NEW.id, 'Likes tea with breakfast.', array_fill(0.2::real, ARRAY[384])::vector);
  RETURN NEW;
END $$;
CREATE TRIGGER fixture_preferences AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION fixture_preferences();
SQL
fi

cd "$server"
npm run build
node dist/index.js > "$artifacts/server.log" 2>&1 &
pids+=("$!")
cd "$agent"
npm run build:main
node --input-type=module -e 'import { createServer } from "vite"; const server = await createServer({ envDir: process.env.KARVIX_BROWSER_ARTIFACTS }); await server.listen();' > "$artifacts/vite.log" 2>&1 &
pids+=("$!")
for attempt in {1..25}; do
  if curl -fsS http://127.0.0.1:18080/ready && curl -fsS -o /dev/null http://localhost:5173; then break; fi
  sleep 1
done
for pid in "${pids[@]}"; do kill -0 "$pid"; done

export E2E_OUT="$artifacts" E2E_WORK_DIR="$artifacts/runtime" UI_SMOKE=browser E2E_SERVER=http://127.0.0.1:18080 PATH="$artifacts/bin:$PATH"
status=0
window_timeout=260s
if [[ "${UI_CHROME_CLOSURE:-0}" == "1" ]]; then window_timeout=420s; fi
timeout "$window_timeout" node eval/ui-e2e.js || status=$?
if [[ "${UI_MEMORY_FIXTURE:-}" == 1 ]]; then
  remaining=$(docker exec "$db" psql -U fixture -d karvix_test -Atc 'SELECT fact_text FROM memory_facts')
  [[ "$remaining" == "Likes tea with breakfast." ]] || status=1
  echo "Memory fixture check status=$status"
fi
if [[ "$status" == 0 && "${UI_LIVE_FRONTEND:-0}" != "1" ]]; then
  grep -Fxq "Chrome requested $UI_FIXTURE_URL" "$artifacts/provider.log" || status=1
fi
if [[ "$status" == 0 ]]; then
  # Compare the independent HTTP log with durable counters, including nested planner calls.
  audio=$(awk '$1=="/openai/v1/audio/transcriptions" && $3=="true" {n++} END {print n+0}' "$artifacts/provider.log")
  chats=$(awk '$1=="/openai/v1/chat/completions" && $3=="true" {n++} END {print n+0}' "$artifacts/provider.log")
  expected="$((audio*3))|$((chats*17))|$((chats*5))"
  for attempt in {1..20}; do
    actual=$(docker exec "$db" psql -U fixture -d karvix_test -Atc 'SELECT sum(groq_stt_seconds),sum(groq_llm_tokens_in),sum(groq_llm_tokens_out) FROM usage_events')
    [[ "$actual" == "$expected" ]] && break
    sleep 0.25
  done
  echo "Groq usage (seconds|input|output) expected=$expected actual=$actual"
  [[ "$audio" -gt 0 && "$chats" -gt 0 && "$actual" == "$expected" ]] || status=1
fi
cat "$artifacts/provider.log"
if grep -Fxq "Unexpected reminder reasoning call" "$artifacts/provider.log"; then status=1; fi
tail -25 "$artifacts/server.log"
exit "$status"
