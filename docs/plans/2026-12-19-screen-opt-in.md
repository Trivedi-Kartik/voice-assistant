# First-run screen privacy and permission controls

## Goal
Make screen sharing an explicit device choice, explain the cloud transfer accurately, and enforce the switch locally.

## Facts checked
- `cat agent/src/main/agent/pcAgentBeta.ts` lines 15–16 grant missing or invalid values. `cat agent/src/main/agent/pcAgentBetaStore.ts` lines 19–25 grant read errors too.
- `rg -n 'captureScreenshotDataUri|desktopCapturer' agent/src/main` shows all three routes use tools/computerUse/screenshotStep.ts:39. Automation actions run in automation/automationRunner.ts:85.
- `cat agent/src/renderer/components/ConsentScreen.tsx` lines 12–17 have no recovery. `grep -A12 'consent:' agent/src/renderer/i18n/dictionaries/en.ts` promises a prompt while `rg 'skipScreenGate' server/src/toolLoop.ts` shows a standing grant can skip it.
- `sed -n '69,78p' agent/src/main/ipc/ipcHandlers.ts` shows a device preference with an existing boolean setter and hello refresh.

## Options
1. Copy and UI only, about 60 lines. Avoids runtime changes but leaves old profiles and stale requests unprotected.
2. Change normalization and recheck at capture and legacy action boundaries, plus optional first-run selection, localized copy, Settings errors and retries. About 180 lines, no migration or new APIs. Existing profiles without an explicit grant must opt in again.

## Decision and cases
Choose 2. Default off for absent, malformed or unreadable preferences. Preserve explicit booleans for returning users, shared per OS profile across accounts. On first run only grant after affirmative consent is stored. Keep controls disabled while saving, surface failures, avoid duplicate calls and never auto-grant on failure. Recheck after asynchronous capture and before new actions. Already dispatched events or uploads cannot be recalled. Keep separate beta, browser and OS controls unchanged. Older releases retain their defaults, so avoid rolling back without explicitly storing false. No change to server messages or languages.

## Verification
First fail device tests for invalid defaults, blocked capture and revocation with fake Electron, and Chrome tests for onboarding, save failures and Settings. Mutation check guards in scratch copies. Verify agent, build renderer and run isolated Electron with synthetic providers and no actual screen capture. Review desktop safety. Update evidence and docs.
