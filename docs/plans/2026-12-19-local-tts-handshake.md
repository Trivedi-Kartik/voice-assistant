# Stop unused speech generation for Kokoro desktops

## Goal
Avoid sending reply text for unnecessary server speech synthesis while preserving compatibility with installed versions.

## Facts checked
- `rg -n 'supportsServerAudio|assistant_audio|KNOWN_CLIENT_FEATURES' server/src/ws/session.ts` shows the hello controls speech at 247 and 313 and screen denial at 754.
- `grep features server/src/ws/clientMessage.ts` accepts up to 32 strings, each up to 64 characters. `rg -n assistant_audio agent/src/main/agent/pcAgentBeta.ts` shows the feature on every hello at 21.
- `rg -n 'tts|speech' server/src/ws/server.e2e.test.ts` shows server speech mocked off at 112. The test must explicitly enable the mock.

## Options
1. Drop assistant_audio. A one-line change would also break the screen-denial signal for existing servers.
2. Add local_tts to every desktop hello, keep assistant_audio and suppress optional speech in the session. About ten runtime lines, no database change or new request. Older servers ignore the extra flag and can still generate unused audio.

## Decision and cases
Choose 2. Each valid hello replaces features on its own connection. Missing flags, legacy clients, disabled speech, repeated hello on permission changes, unknown features and independent accounts keep existing behavior. Suppress only future speech starts. Already dispatched requests cannot be recalled. Roll back by reverting both changes. Deploy the server first when authorized.

## Verification
Fail desktop hello fixtures and a real WebSocket test with speech enabled first. Verify older clients still receive audio metadata and local clients do not invoke the provider. Run both packages' verify scripts, protocol tests, a scratch mutation, isolated Linux Electron and required reviews. Never use production services.
