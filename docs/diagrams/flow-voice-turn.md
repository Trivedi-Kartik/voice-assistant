# Flow: one voice turn

One voice turn is one `audio_end` from the desktop, handled by `Session.runTurn`. The diagram shows the happy path with a single client tool call, then the reply and TTS. The renderer records 250 ms webm/opus chunks, the main process forwards them over the WebSocket, and the server transcribes, recalls memories, runs the bounded tool loop and sends `assistant_text`. The renderer speaks the reply and resumes listening in continuous mode. Pauses for confirmation and for the PC agent are separate flows (see the links at the end).

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant R as Renderer (micCapture, App.tsx)
  participant M as Desktop main (ws/connection.ts)
  participant S as Server WS Session (runTurn)
  participant W as Groq Whisper (STT)
  participant DB as Postgres pgvector (memory)
  participant L as Groq LLM (gpt-oss-120b via runToolLoop)
  participant T as Desktop tools (agent/src/main/tools)
  participant TTS as Speech (server TTS or local voice)

  U->>R: Press hotkey or mic, speak
  loop Every 250 ms while recording
    R->>M: audio chunk via IPC (base64 webm/opus)
    M->>S: audio_chunk (WS)
  end
  R->>M: silence detected, audio end via IPC
  M->>S: audio_end (WS)
  Note over S: Buffer must be non-empty. Trim history to 20 user turns. Take per-user lock (turnInProgress if busy)
  S->>S: Check daily turn cap (BYOK exempt), resolve key
  S->>W: transcribe with forced language (whisper-large-v3)
  W-->>S: transcript text
  alt Empty or under 2 letters or digits
    S-->>M: error stt_empty message
    M-->>R: error
    Note over S: Turn ends
  else Transcript ok
    S-->>M: transcript (WS)
    M-->>R: transcript, UI shows thinking
    S->>S: Append user message to history and DB, create Task row
    Note over S: Pending confirmation or PC task answer handled first (see flow-tool-confirmation and flow-pc-task)
    S->>DB: findRelevantMemories (pgvector top 5, distance under 0.8)
    DB-->>S: memory facts (errors swallowed, turn continues)
    S->>S: buildSystemPrompt with memories
    loop Up to 6 steps in runToolLoop
      S->>L: chat completion with tool schemas for this device
      L-->>S: assistant message, maybe tool_calls
      alt Client tool call (e.g. open_app)
        S-->>M: tool_call callId name args (WS)
        M->>T: dispatch by name, zod args, 10 s timeout
        T-->>M: ToolResult ok message
        M-->>S: tool_result callId result (WS)
        S->>S: Push tool message to history, continue loop
      else No tool calls (final answer)
        S->>S: sanitizeAssistantText, save to DB
        S-->>M: assistant_text (WS, audioFollows when server TTS on)
        M-->>R: assistant_text
        opt Server neural voice enabled and client announced assistant_audio
          S-->>M: assistant_audio chunks per sentence (WS)
          M-->>R: assistant_audio
        end
      end
    end
    R->>TTS: speak reply (server audio, local neural, or system voice fallback)
    TTS-->>U: spoken reply
    Note over R: If session still active and generation matches, startListening again (continuous mode)
  end
  S->>S: finishTurnEarly: history to Redis (1 h), usage recorded, lock released
```

## Notes

- **Cancel.** Pressing the hotkey mid-turn sends `task_cancel`. The loop checks cancellation before each step and after tool calls; an in-flight LLM call or client tool is not aborted.
- **Loop bound.** Exhausting 6 steps returns `completed` with no reply sent. This is a documented gap in `docs/flows/voice-turn.md` and is shown here as the code does it (unverified in production).
- **Leaked tool call.** If the model writes a tool call as prose, the loop retries up to 2 times, then sanitizes or falls back.
- The Linux fixture compares `usage_events` token and STT-second columns against scripted provider responses. See [usage semantics](../flows/rate-limits-and-byok.md).

## Source of truth

- `agent/src/renderer/App.tsx`, `agent/src/renderer/audio/micCapture.ts`, `agent/src/renderer/audio/silenceDetector.ts`
- `agent/src/preload/index.ts`, `agent/src/main/ipc/ipcHandlers.ts`, `agent/src/main/index.ts`, `agent/src/main/ws/connection.ts`
- `server/src/ws/server.ts`, `server/src/ws/clientMessage.ts`, `server/src/ws/session.ts` (`runTurn`, `finishTurnEarly`, `speak`)
- `server/src/ws/userLock.ts`, `server/src/ws/historyTrim.ts`, `server/src/rateLimit.ts`, `server/src/groqKey.ts`
- `server/src/stt.ts`, `server/src/llm.ts`, `server/src/toolLoop.ts`
- `server/src/memory/memoryStore.ts`
- `server/src/protocol.ts`, `agent/src/shared/protocol.ts`
- `agent/src/main/tools/index.ts` (dispatch and timeout)

Validation: read-only (sequenceDiagram block checked by reading: participants, arrows, `alt`, `loop`, `opt` and `end` blocks balanced). Not parser-validated in this pass.
