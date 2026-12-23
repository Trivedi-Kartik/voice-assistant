# Plan: Voice home and conversation (2026-12-19)

## Goal
Make the signed-in assistant easy to start, understand and interrupt in the existing desktop window. Offer useful localized phrases without triggering actions on click.

## Facts checked
- `sed -n '302,415p' agent/src/renderer/App.tsx` lines 339–389 mount the header, error notices, orb, transcript and overlays. Lines 1–24 import existing audio and UI modules.
- `head -65 agent/src/main/window.ts` lines 8–18 configure a 480x760 window with a 380x560 minimum. Preserve sandbox and focus behavior.
- `cat agent/src/renderer/components/MicButton.tsx` lines 8–24 route all states through one toggle. `rg -n 'locator|screenshot' agent/eval/ui-e2e.js` lines 200–234, 288–297 and 439–447 check Settings, idle, transcript and Stop.

## Cases
Loading, consent and login remain separate. Signed in with no turns, long transcript, active step, thinking, speaking, listening, muted OS mic, disconnected and retry. Keep stop reachable, avoid stale status after cancelling, cover missing locale, all eight languages, narrow and wide layouts, keyboard navigation and reduced motion. No new capture, IPC, data access, model calls or persistence. Clear view on logout. No replay from examples.

## Options (at least 2, usually 3)
1. Restyle the orb only. Around 50 lines, no API changes. Leaves limited conversation space and unclear Stop.
2. New signed-in home, shared mic control, compact conversation footer and localized rotating example list. A few hundred renderer lines. Preserves existing state and auth. No new dependency or migration. Need regression coverage for old selectors.
3. New floating native window and always-on overlay. Requires new window lifecycle, accessibility and focus checks. Defer until the main window works.

## Decision
Choose 2. Use a warm background, teal landscape drawn in SVG, clear text states and a fixed voice control during conversations. Leave all permissions, task execution and hotkeys with existing handlers. Roll back by reverting the renderer slice.

## Changes
- [x] User expanded the scope to all screens. Replace the auth and loading art, theme every panel, keep explicit consent, link labels to fields and test login and signup independently. Use a single CSS palette and shared mark. Avoid initial opacity transitions that darken screenshots. No changes to authentication endpoints or permissions.
- [x] Replace signed-in orb and cards in App with VoiceHome, localized examples and dedicated styles. Update transcript and mic icons.
- [x] Preserve Settings, Help, automation, retry and all existing accessible control names.

## Verification
- [x] Red first with independent headless browser tests for keyboard, examples, Stop and translations. Run agent verify and isolated Electron workflow. Inspect screenshots, record limitations and verify no production access.

## Risks and open questions
Visual treatment is proposed. Packaged Windows, physical microphone, screen readers and real localization reviews remain unverified.
