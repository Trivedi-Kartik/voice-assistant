# server/src/memory

**Purpose:** Durable conversation records plus per-user "remembered preferences" with semantic recall (pgvector). The live working history is kept in Redis by `ws/session.ts`; this folder is the durable side.

## Files

| File | Responsibility |
|---|---|
| `conversationStore.ts` | `createConversation()` and `appendMessage()` (writes a `Message` row, bumps `Conversation.lastActiveAt`, returns the message id) |
| `embeddings.ts` | `embedText()`: local `Xenova/all-MiniLM-L6-v2` (384-dim, mean pooled, normalized) via a lazily imported `@xenova/transformers`; weights download on first use |
| `memoryStore.ts` | `saveMemoryFact()` (raw SQL insert with `::vector`) and `findRelevantMemories()` (cosine distance `<=>`, top 5, keeps only distance < 0.8) |

## How it fits

- `ws/session.ts`: `createConversation` on a new session, `appendMessage` per turn (also from `toolLoop.ts` for the final assistant text), `findRelevantMemories(userId, transcript)` once per turn (folded into the system prompt), `saveMemoryFact` from the server tool `remember_preference` (`handleServerTool`).
- Tables: `Conversation`, `Message`, `MemoryFact` (see [../../prisma/README.md](../../prisma/README.md)). Redis history buffer: `../redis.ts` (`conv:<userId>:<conversationId>`, 1 h TTL).
- Flow doc: [memory](../../../docs/flows/memory.md).

## Invariants & gotchas

- **Memory is only written when the assistant explicitly calls `remember_preference`.** No passive scanning of conversations; this keeps what is stored attributable and explainable.
- **Prisma cannot type `vector`**: all reads and writes of `memory_facts.embedding` use `$executeRaw` / `$queryRaw`. Always filter by `user_id` in any new query (the vector search is the only cross-row scan).
- **Dynamic import is deliberate.** A static import of `@xenova/transformers` pulls `onnxruntime-node` (native); on at least one real Windows machine it failed to load and crashed the entire server at startup. Do not make it a top-level import. Callers wrap `embedText` in try/catch so memory failure never breaks a voice turn.
- **Write failures must not affect the turn**: `appendMessage` and memory calls are used with `.catch(...)` in the session and loop.
- The first embedding after a fresh deploy is slow (model download). `embeddings.ts` mentions an `env.cacheDir` default that does not exist in `env.ts` (stale comment).
- `MemoryFact.lastUsedAt` exists in the schema but nothing in this folder updates it (grep within `server/src` only; unverified elsewhere).
- Embedding dimension 384 is baked into the migration (`vector(384)`); changing the model needs a migration and re-embedding.

## When you change X, also change Y

- Embedding model or dimension: `prisma/schema.prisma` + a new migration, re-embed existing rows, `RELEVANCE_THRESHOLD` (0.8 was chosen empirically).
- `remember_preference` args: `../tools/toolDefinitions.ts` and the zod parse in `ws/session.ts`; memory messages in `../i18n/messages.ts`.
- Message/Conversation schema: `../ws/session.ts` persistence code and `docs/flows/memory.md`.

## Tests

None in this folder (the session tests mock it). Run `npm test` from `server/`.
