# Entity-relationship diagram (Postgres, Prisma)

This diagram covers the 11 models in `server/prisma/schema.prisma`. Postgres on Neon holds all durable data. Only key fields are shown, with types as Prisma declares them; `PK`, `FK` and `UK` mark keys. Secret-bearing columns are named but their values are never stored in plaintext: `passwordHash` is a bcrypt hash, `tokenHash` is a SHA-256 of the refresh token, and the `*Enc` columns are AES-256-GCM ciphertext. The `embedding` column is pgvector `vector(384)`, which Prisma exposes as `Unsupported`; reads and writes go through raw SQL in `server/src/memory/memoryStore.ts`.

```mermaid
erDiagram
  User {
    String id PK "uuid"
    String email UK
    String passwordHash "bcrypt hash, never plaintext"
    String displayName
    String plan "default free"
    Bytes groqApiKeyEnc "BYOK ciphertext"
    String plannerProvider
    String plannerModel
    Bytes plannerApiKeyEnc "ciphertext"
    String language "default en"
    DateTime invitedAt
    DateTime createdAt
    DateTime updatedAt
  }
  Device {
    String id PK "uuid"
    String userId FK
    String deviceName
    String platform
    Json capabilities "tool names, default empty array"
    DateTime lastSeenAt
    DateTime revokedAt "nullable, no code path sets it"
    DateTime createdAt
  }
  RefreshToken {
    String id PK "uuid"
    String userId FK
    String deviceId FK
    String tokenHash "SHA-256 of raw token"
    String replacedById UK "nullable, self FK"
    DateTime expiresAt
    DateTime revokedAt
    DateTime createdAt
  }
  UsageEvent {
    String id PK "uuid"
    String userId FK
    Date day "unique with userId"
    Int groqSttSeconds
    Int groqTokensIn
    Int groqTokensOut
    Int turnCount
  }
  ToolInvocation {
    String id PK "uuid"
    String userId FK
    String deviceId FK
    String toolName
    Json args
    Json result "nullable"
    String status "pending success error timeout"
    DateTime createdAt
    DateTime completedAt
  }
  Conversation {
    String id PK "uuid"
    String userId FK
    String deviceId "plain string, no relation"
    String title
    DateTime startedAt
    DateTime lastActiveAt
    Boolean archived
  }
  Message {
    String id PK "uuid"
    String conversationId FK
    String role "system user assistant tool"
    String content "Text"
    String toolName
    String toolCallId
    DateTime createdAt
  }
  Task {
    String id PK "uuid"
    String userId FK
    String deviceId FK
    String conversationId FK
    String goal "Text, best effort"
    String status "running completed paused failed cancelled"
    DateTime startedAt
    DateTime completedAt
  }
  TaskStep {
    String id PK "uuid"
    String taskId FK
    Int stepIndex
    String kind "tool_call server_tool automation confirmation_gate assistant_text"
    String toolName
    Boolean resultOk
    String resultMessage "Text"
    DateTime createdAt
  }
  MemoryFact {
    String id PK "uuid"
    String userId FK
    String factText "Text"
    vector embedding "pgvector vector(384), raw SQL only"
    String sourceMessageId FK "nullable, SetNull on delete"
    DateTime createdAt
    DateTime lastUsedAt
  }
  AutomationStep {
    String id PK "uuid"
    String taskId "plain string, no FK"
    String userId FK
    String deviceId "plain string, no relation"
    Int stepIndex
    Json action "decided action, never a screenshot"
    String risk "low or high"
    Boolean confirmed
    Boolean resultOk
    String resultMessage "Text"
    DateTime createdAt
  }

  User ||--o{ Device : "owns"
  User ||--o{ RefreshToken : "has"
  User ||--o{ UsageEvent : "has"
  User ||--o{ ToolInvocation : "has"
  User ||--o{ Conversation : "has"
  User ||--o{ MemoryFact : "has"
  User ||--o{ AutomationStep : "has"
  User ||--o{ Task : "has"
  Device ||--o{ RefreshToken : "issued to"
  Device ||--o{ ToolInvocation : "ran on"
  Device ||--o{ Task : "ran on"
  RefreshToken |o--o| RefreshToken : "replaced by"
  Conversation ||--o{ Message : "contains"
  Conversation ||--o{ Task : "groups"
  Message |o--o{ MemoryFact : "source of"
  Task ||--o{ TaskStep : "has steps"
```

## Indexes and constraints (from schema and migrations)

- `users`: unique on `email`.
- `usage_events`: unique on (`userId`, `day`).
- `refresh_tokens`: index on `userId`, index on `tokenHash`; `replacedById` is unique.
- `tool_invocations`: index on (`userId`, `createdAt`).
- `conversations`: index on (`userId`, `lastActiveAt`).
- `messages`: index on (`conversationId`, `createdAt`).
- `memory_facts`: index on `userId`. **No vector index** on `embedding` is declared in the schema or migrations; similarity search (`embedding <=> ...` in `memoryStore.ts`) is therefore an unindexed scan over the user's rows, unverified at production volume.
- `tasks`: index on (`userId`, `startedAt`) and on `conversationId`.
- `task_steps`: index on (`taskId`, `stepIndex`).
- `automation_steps`: index on `taskId`, index on (`userId`, `createdAt`).
- `devices` (including `userId`) and `tool_invocations.device_id` have no explicit index beyond the primary key or the composites above. Unverified whether this matters at current scale.

## Relations: notes and gaps

- **Models with no direct relation to a parent:** none has zero relations. `User` is the root and has relations to 8 child models; the rest are reachable from it. The loosely linked ones are below.
- **`AutomationStep.taskId`** is a plain string with no foreign key; it does not reference `tasks` (the migration adds only the `user_id` FK). `AutomationStep.deviceId` is also a plain string with no relation to `devices`.
- **`Conversation.deviceId`** is a plain string with no relation to `devices`. The schema comment says it is metadata, not a partition boundary.
- **`ToolInvocation`** has no link to `Task` or `Conversation`; it is joined to a turn only by time and user.
- **`Message`** has no `userId`; ownership is through `Conversation`.
- **`RefreshToken` self-relation** (`replacedBy` / `replacedFrom`) forms the rotation chain; `killChain()` revokes by (`userId`, `deviceId`), not by walking the chain (`server/src/auth/refreshTokens.ts`).
- **Unverified:** `Device.revokedAt` is read at WS connect (`server/src/ws/server.ts`) but no code path sets it (grep found only reads). Refresh does not check it.

## Source of truth

- `server/prisma/schema.prisma` (all models, relations, indexes, comments)
- `server/prisma/migrations/20260804094240_init/migration.sql` (refresh_tokens, tool_invocations indexes)
- `server/prisma/migrations/20260804094320_phase2_memory/migration.sql` (pgvector extension, `vector(384)`, conversations, messages, memory_facts indexes)
- `server/prisma/migrations/20260906081358_add_automation_step/migration.sql` (automation_steps FK: user only)
- `server/prisma/migrations/20260919124046_add_task_and_task_step/migration.sql` (tasks, task_steps FKs and indexes)
- `server/prisma/migrations/20261115120000_add_planner_model/migration.sql` (User planner columns)
- `server/src/memory/memoryStore.ts` (raw SQL pgvector queries)
- `server/src/auth/refreshTokens.ts`, `server/src/ws/server.ts` (revokedAt reads)

Validation: read-only (erDiagram block checked by reading: type keyword, attribute syntax, relation syntax). Not parser-validated in this pass.
