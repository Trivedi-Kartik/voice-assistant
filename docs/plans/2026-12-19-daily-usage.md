# Today's recorded usage in Settings

## Goal
Help a tester understand daily model usage without a paid service, exposing only the signed-in account's totals.

## Facts checked
- `tail -28 server/src/rateLimit.ts` lines 65–91 upsert one UsageEvent per user and UTC day. Writes are asynchronous. Redis gates quotas separately.
- `sed -n '207,218p' server/src/auth/routes.ts` shows requireAuth and req.auth.userId. `sed -n '117,165p' agent/src/main/auth/authManager.ts` shows bearer requests in main.
- `rg -n 'theme|sections' agent/src/renderer/components/SettingsPanel.tsx` lines 129–163 show jump destinations and cards. Desktop auth crosses preload, IPC and jarvis.d.ts.

## Cases
Show the UTC date, recorded voice turns, transcription seconds, input and output tokens. Absent row means zero. Keep account identity server-derived, ignore supplied IDs, disable HTTP caching and clear on unmount. No API key, transcript, row ID, or charge estimate. Repeated clicks while busy, server failure, malformed response, expired token, account switch and old server must never show invented or stale values. Refresh on demand. Each request gets its own current day. Existing clients keep working.

## Options and decision
1. Add totals to planner settings. About 50 lines but would couple independent failures and query on every Settings open.
2. A read-only GET and one narrow bridge method, about 120 lines plus tests. Choose this for independent failure and a single indexed query on demand. No migrations, model calls, timers or new dependencies. Revert UI then endpoint to roll back.

## Verification
First fail an authenticated HTTP test with a second user ID and a Chrome test for the missing usage card. Check empty, populated, invalid, retry, localization, busy and account boundaries. Verify server and desktop, isolated Linux Electron with disposable stores, scratch mutation of ownership, review and log limitations.
