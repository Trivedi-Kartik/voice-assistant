# System design

Karvix has two independently built packages. The Electron desktop client (`agent/`) holds the microphone, the speakers and all OS access. The hosted Node server (`server/`) holds the LLM loop, identity and durable data, and never touches the OS. The trust boundary sits between them: the server sends structured tool calls down the WebSocket and the desktop decides whether and how to run them. Renderer code only reaches the main process through the narrow `window.jarvis` API from the preload script.

```mermaid
flowchart LR
  subgraph USER_MACHINE["User machine: desktop trust zone (OS access)"]
    direction TB
    subgraph ELECTRON["Electron agent (agent/)"]
      direction TB
      REN["Renderer (React UI, mic capture, playback)"]
      PRE["Preload (window.jarvis only)"]
      MAIN["Main process (Node: WS client, tools, PC agent, auth)"]
      OSTOOLS["Client tools and PC agent (agent/src/main/tools, agent/src/main/agent)"]
      LOCALTTS["Local voice (Kokoro via sherpa-onnx worker, system TTS fallback)"]
      TOKSTORE["Refresh token store (safeStorage, encrypted file)"]
    end
    OS["Operating system (apps, files, windows, clipboard)"]
  end

  subgraph SERVER_HOST["Hosted server: Render Docker (server/, no OS access)"]
    direction TB
    subgraph HTTP["Express HTTP (server/src/index.ts)"]
      HEALTH["/health /ready /privacy"]
      AUTHR["/auth routes (signup, login, refresh, ws-ticket)"]
      VISIONR["/vision routes (requireAuth)"]
    end
    subgraph WSS["WebSocket server (server/src/ws)"]
      WSSRV["ws/server.ts (ticket check, binds identity)"]
      SESSION["Session.runTurn (one per connection)"]
      LOCK["userLock (in-memory per user)"]
    end
    TOOLLOOP["toolLoop.ts (bounded, max 6 steps)"]
    AGENTRUN["agent/ AgentRunner (pc_task planner, gate)"]
    MEM["memory/ (pgvector recall, local embeddings)"]
    GATES["rateLimit.ts, pc_task cap, TTS char cap"]
  end

  subgraph EXTERNAL["External services (third party)"]
    direction TB
    GROQ_STT["Groq Whisper (speech to text)"]
    GROQ_LLM["Groq openai/gpt-oss-120b (tool-calling LLM)"]
    GROQ_VIS["Groq vision model (screen describe and locate)"]
    GTTS["Google Cloud TTS Chirp 3 HD (optional neural voice)"]
    BYOK["BYOK planner providers (allowlisted hosts, user key)"]
    PG[("Postgres on Neon (Prisma, pgvector vector(384))")]
    REDIS[("Redis on Upstash (tickets, counters, history, TTS counter)")]
    SENTRY["Sentry (optional, SENTRY_DSN)"]
  end

  REN -- "window.jarvis calls" --> PRE
  PRE -- "IPC (ipcHandlers.ts)" --> MAIN
  MAIN -- "IPC events to renderer" --> REN
  MAIN --> TOKSTORE
  MAIN --> LOCALTTS
  MAIN -- "tool_call dispatch" --> OSTOOLS
  OSTOOLS -- "native calls" --> OS

  MAIN -- "HTTPS JSON (login, refresh, ws-ticket)" --> AUTHR
  MAIN -- "WSS /ws?ticket (audio, tool_result, agent_response)" --> WSSRV
  WSSRV -- "tool_call, assistant_text, assistant_audio, agent_request" --> MAIN

  WSSRV --> SESSION
  SESSION --> LOCK
  SESSION --> TOOLLOOP
  SESSION --> AGENTRUN
  SESSION --> MEM
  SESSION --> GATES
  TOOLLOOP -- "tool_call and tool_result over WS" --> SESSION

  AUTHR -- "Prisma" --> PG
  SESSION -- "Prisma (durable rows)" --> PG
  MEM -- "raw SQL pgvector" --> PG
  WSSRV -- "GETDEL ticket" --> REDIS
  SESSION -- "history buffer, TTS counter" --> REDIS
  GATES -- "daily counters" --> REDIS
  VISIONR -- "vision calls" --> GROQ_VIS

  SESSION -- "STT audio" --> GROQ_STT
  TOOLLOOP -- "chat completion with tool schemas" --> GROQ_LLM
  AGENTRUN -- "one function call per step" --> GROQ_LLM
  AGENTRUN -- "optional user model" --> BYOK
  SESSION -- "per sentence speech (if configured)" --> GTTS
  SERVER_HOST -. "error reports" .-> SENTRY

  OS -. "never reached from server" .- SERVER_HOST
```

## Notes

- **Trust boundary.** The server never executes OS actions. Every client tool runs in `agent/src/main/tools/`, and every PC-agent step runs through `agent/src/main/agent/agentHost.ts`, which re-checks risky actions on the device. The dashed line means "no edge exists": there is no server path to the OS.
- **Identity.** The server binds `{userId, deviceId}` once at WS connect from a single-use 30 s ticket. No later message carries identity. Access JWT lives only in main-process memory; the refresh token is encrypted on disk (`safeStorage`, falling back to an obfuscating store on Linux `basic_text`; see `docs/flows/auth-and-sessions.md`).
- **Local vs. external embeddings.** Memory embeddings are computed in-process with `Xenova/all-MiniLM-L6-v2` (`server/src/memory/embeddings.ts`), so no embedding API is called. The model weights are fetched on first use; the exact host is unverified here.
- **Local voice.** The desktop Kokoro voice is local (`agent/src/main/voice/`). The Google TTS tier is server-side and only used when `GOOGLE_TTS_API_KEY` is set and the client announced `assistant_audio`.
- **BYOK.** Planner providers are an allowlist with fixed base URLs (`server/src/agent/providers.ts`). The hostnames shown are the allowlist entries that appeared in code: openai, anthropic, google, openrouter, together, mistral, deepseek. Used only when the user set a provider.
- **Redis is ephemeral.** Redis holds tickets, counters, the 1 h conversation history buffer and the monthly TTS character counter. If Redis is down, WS auth, the daily caps and history all break (see `docs/CURRENT_ARCHITECTURE.md` and `server/README.md`).
- **Single instance.** `userLock` is in-memory; it does not hold across multiple server instances (unverified deployment assumption: one Render instance).
- **Unverified:** Sentry wiring is shown as optional from `index.ts` (`Sentry.init({dsn})`); whether a DSN is set in production was not checked.

## Source of truth

- `server/src/index.ts` (routes, Sentry, error middleware)
- `server/src/ws/server.ts`, `server/src/ws/session.ts`, `server/src/ws/userLock.ts`
- `server/src/toolLoop.ts`, `server/src/llm.ts`, `server/src/stt.ts`, `server/src/vision.ts`, `server/src/groqKey.ts`
- `server/src/memory/memoryStore.ts`, `server/src/memory/embeddings.ts`
- `server/src/agent/runner.ts`, `server/src/agent/providers.ts`, `server/src/agent/wsDevice.ts`
- `server/src/tts/googleTts.ts`, `server/src/rateLimit.ts`, `server/src/redis.ts`, `server/src/db.ts`
- `server/src/auth/routes.ts`, `server/src/auth/wsTicket.ts`
- `server/prisma/schema.prisma` (pgvector extension and `vector(384)`)
- `agent/src/main/index.ts`, `agent/src/main/ipc/ipcHandlers.ts`, `agent/src/preload/index.ts`
- `agent/src/main/ws/connection.ts`, `agent/src/main/auth/authManager.ts`, `agent/src/main/auth/tokenStore.ts`
- `agent/src/main/tools/index.ts`, `agent/src/main/agent/agentHost.ts`, `agent/src/main/voice/neuralVoice.ts`

Validation: read-only (brackets, quotes and the `flowchart` keyword checked by reading; not parser-validated in this pass).
