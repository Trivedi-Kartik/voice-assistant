# Flow: memory (facts, embeddings, retrieval) and conversation storage

Verified against code on 2026-12-12.

## Purpose
Three different "memories" exist and are easy to confuse:
1. **Long-term facts** (`MemoryFact`, pgvector): written only when the model calls `remember_preference`, retrieved every turn into the system prompt.
2. **Working history** (Redis, 1 h TTL): the LLM message list for the current conversation.
3. **Durable transcript** (`Conversation`/`Message` in Postgres): an audit/record of user and assistant text, not read back into prompts.

## Actors / files
`server/src/memory/{memoryStore,embeddings,conversationStore}.ts`, `server/src/ws/session.ts`, `server/src/ws/historyTrim.ts`, `server/src/redis.ts`, `server/src/tasks/taskStore.ts`, `server/prisma/schema.prisma` (models `MemoryFact`, `Conversation`, `Message`, `Task`, `TaskStep`), migration `20260804094320_phase2_memory` (creates the `vector` extension).

## Review and forget a saved preference

Open Settings → Saved memories → View memories. The renderer asks only on demand. It displays plain text in pages of 20 ordered by UUID. Hide clears the local list. Loading more uses the last ID as a cursor and still works if that row was just deleted. Reopen the list to see new facts.

The main process calls the authenticated `GET /auth/me/memories` route. On Forget, it re-reads the exact ID for confirmation. The native dialog defaults to Cancel. Only an explicit confirmation in the same session permits `DELETE /auth/me/memories/:id`. The database deletes the fact and its vector in one operation scoped by user and ID. A missing or foreign record yields the same 404.

Subsequent retrievals cannot return the deleted row. Existing messages, conversation context, duplicate facts and prompts already in flight are unaffected. This action does not disable future memory saving.

## Sequence A: writing a fact
1. During a turn the model calls `remember_preference{fact}` (definition `tools/toolDefinitions.ts:187`, kind `server`, low risk, not gated). Description tells it to save only durable preferences, written in third person.
2. `toolLoop.ts:157-160` routes server tools to `Session.handleServerTool` (`session.ts:692`), which zod-checks `fact` (min 3 chars) and calls `saveMemoryFact(userId, fact, sourceMessageId)` (`:695-700`). `sourceMessageId` is the user's durable `Message` id for this turn (`:418`).
3. `saveMemoryFact` (`memoryStore.ts:17-24`): `embedText` then raw SQL `INSERT INTO memory_facts (... embedding ...) VALUES (... ::vector ...)`. Prisma cannot type the column (`Unsupported("vector(384)")`, `schema.prisma:221`), hence raw SQL.
4. Spoken result is localized `factSaved`/`factNotSaved`/`factSaveFailed` (`i18n/messages.ts`).

## Sequence B: retrieval into the prompt
1. After pre-loop confirmation handling, `findRelevantMemories(userId, transcript)` (`session.ts:539`). Errors are caught and ignored.
2. `memoryStore.ts:36-47`: embed the transcript, `ORDER BY embedding <=> query LIMIT 5` filtered by `user_id`, keep rows with cosine distance < 0.8 (`RELEVANCE_THRESHOLD`, `:31`).
3. `buildSystemPrompt(memories, language)` (`session.ts:63-74`) appends a language directive (non-English only) and "Things you know about this user from past conversations:" + bullet facts. It replaces `history[0]` each turn (`:543`), so facts never accumulate in history.
4. `lastUsedAt` exists on the model but nothing updates it (unverified: no writer found by grep).

## Embeddings
`embeddings.ts`: `Xenova/all-MiniLM-L6-v2`, 384 dims, mean-pooled and normalized, loaded with a **dynamic** `import("@xenova/transformers")` (`:22-31`) so a failing native `onnxruntime-node` cannot crash server boot, only memory features. Weights download on first use and are cached on disk, so the first embed after a fresh deploy is slow. The comment mentioning `env.cacheDir` is stale (no such env var).

## Sequence C: working history and durable transcript
1. New connection: `Session.create` makes a new `conversationId` (uuid) and inserts a `Conversation` row (`session.ts:170-190`). If `resumeConversationId` were passed it would load history from Redis; `ws/server.ts:90` never passes it.
2. Per turn the user's transcript is pushed to `history` and `appendMessage(...,"user")` (`:414-418`); the final assistant text is appended in `toolLoop.ts:124` or `speakAndEndTurn` (`session.ts:594-600`). `appendMessage` also bumps `Conversation.lastActiveAt` (`conversationStore.ts:31`). Tool messages are not stored durably (only in Redis history and `ToolInvocation`/`TaskStep`).
3. `trimHistory` runs at the start of every turn, keeping the system prompt plus the last 20 user turns, cutting only at a `user` message so a `tool_calls` message is never separated from its results (`historyTrim.ts:8-17`).
4. End of turn: `persist()` writes `JSON.stringify(history)` to `conv:<userId>:<conversationId>` with 1 h TTL (`session.ts:754-761`, `redis.ts:20-24`).
5. A `resume{conversationId}` client message reloads history from Redis (`session.ts:219-221,252-256`) but the desktop client never sends it (`grep '"resume"' agent/src` finds only the type in `shared/protocol.ts`). On reconnect the user therefore starts a fresh conversation with empty history; long-term facts still apply.
6. Per turn a `Task` row (+ `TaskStep` rows) records goal and outcome (`taskStore.ts`), marked failed on disconnect (`session.ts:286-290`).

## Message / data shapes
`MemoryFact{id,userId,factText,embedding,sourceMessageId,createdAt,lastUsedAt}`, `RelevantMemory{factText,distance}`, `ChatMessage`, `Conversation`, `Message{role,content,toolName?,toolCallId?}`, `Task`, `TaskStep{kind: tool_call|server_tool|automation|confirmation_gate|assistant_text}`. Redis key `conv:{userId}:{conversationId}`.

## Failure modes
| Failure | Result |
|---|---|
| Embedding model fails to load | memory save returns `factSaveFailed`; retrieval returns [] and logs; voice loop unaffected |
| Redis down | `persist()` throws after the reply was already sent; history lost on next connect; WS auth also fails |
| Postgres hiccup on `appendMessage`/`createTask` | logged, turn continues |
| Unbounded facts | no cap or de-duplication on `memory_facts` (unverified: no code found) |

## Invariants not to break
Facts are written only by an explicit tool call, never by passive scanning. Every read/write of the vector column is scoped by `user_id`. Never let one user's facts reach another's prompt. Keep the 384-dim model and the `vector(384)` column in lockstep; changing the model needs a migration and re-embedding.

## Observations
`schema.prisma:206-215` says the column is "indexed like any other", but the model only declares `@@index([userId])` and the migrations create only the extension (grep for hnsw/ivfflat finds nothing), so similarity search is a per-user sequential scan. Fine at small scale; revisit if facts per user grow.

## Where to change what
Threshold/limit: `memoryStore.ts:31,36`. Prompt wording: `session.ts:63-74`. History window: `historyTrim.ts:8`. Retention TTL: `redis.ts:20`. Schema changes: `db-migration` skill (never run migrations against `server/.env`; it is the live Neon DB).

## Tests
`server/src/ws/historyTrim.test.ts`, `ws/session.test.ts`. No tests for `memoryStore`/`embeddings` (they need Postgres/pgvector and a model download; unverified).
