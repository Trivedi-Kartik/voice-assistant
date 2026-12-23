# Plan: Karvix desktop assistant  (2026-12-19)

See the [implementation tracker](../IMPLEMENTATION_TRACKER.md) for completed pieces, current work and the next queue. A phase checkbox stays open until its full scope is verified.

## Goal

Help a person finish everyday work across Windows and Linux by speaking, correcting and checking what changed without leaving their active app. Start with one repeatable daily workflow and publish results per platform before widening access.

## Facts checked

- `rg -n 'VoiceOrb|Particles|BotMascot|PortalGrid|spokenStop' agent/src/renderer/App.tsx` — lines 247, 309, 373–384 show English playback interruption and the current decorative home with a transcript.
- `rg -n 'confirm|verify|cancel' server/src/agent/runner.ts` — lines 254–277 already gate screen, outbound and risky actions. Lines 289–295 feed a lost action reply back as an ordinary failure. Line 312 treats a rejected optional check as success. `rg -n 'expect\b' server/src/agent/{actions,planner,scriptedPlanner}.ts` shows no standard planner wiring for that optional check. Fixing it alone cannot prove normal outcomes.
- `sed -n '70,92p' agent/src/main/agent/agentHost.ts` — window verification can pass without observable windows. Lines 19–49 already guard sensitive input. `rg -n appendFile agent/src/main/agent/skills.ts` line 56 shows why repeating a write after a lost reply matters.
- [Earlier roadmap](2026-12-12-voice-agent-capability-roadmap.md) and [test records](../testing/EVIDENCE.md) provide the starting suite. Physical microphones, shipped builds and real daily success rates remain **unverified**. Discard percentage estimates until measured.

### Public workflow research, 19 December

These are observable interaction patterns from published material. Internal architectures and comparative performance are unknown.

| Product and source | Observed workflow | Karvix design and test |
|---|---|---|
| [OpenAI Skydive](https://openai.com/index/meet-skydive/) | Watch desktop actions and redirect by speech while working | Interrupt a draft with “make that Friday”. Invalidate queued Thursday actions and check the new draft. |
| [Meta Muse](https://www.meta.com/help/superintelligence/1331373868832401/) | Ongoing conversation, connected apps and upcoming reminders | Resume with “what’s left?” after restart. Show pending work and its source, scoped to this account. |
| [Microsoft 365 Copilot Vision](https://support.microsoft.com/en-us/microsoft-365-copilot/use-vision-microsoft-365-copilot) | Explicit sharing indicator during spoken help | Show exactly what is shared and one local Stop sharing control. Verify no new capture after revocation. |
| [Wispr Flow](https://try.wisprflow.ai/) | Personal spellings, styles and spoken corrections | Offer to save corrected names locally. Test a correction, forgetting it and switching accounts. |

### Product hypothesis

Start with people who switch between browser research, notes and follow-ups. Karvix should remember how they like to work while keeping each action inspectable. Test whether users choose to repeat a routine across three days without prompting. This is a proposed distinction, not a market exclusivity claim.

**Example** — “Save the key points from this article in my project notes and remind me in twenty minutes.” Ask which open page or notes file if ambiguous. Preview title, link and three bullets. “Actually use my launch notes.” Replace the destination before writing. Check the saved text and scheduler entry independently. Say “Saved three points in Launch notes. I’ll remind you in twenty minutes.” If only the note succeeded, offer to retry just the reminder. Offer to remember the routine only on request. Never save blanket approval.

## Cases

| Situation | Required outcome |
|---|---|
| First run, denied microphone, empty speech, malformed event | Explain capture and cloud processing. Offer keyboard access and retry. Dispatch nothing ambiguous. |
| Normal, corrected, interrupted or partially completed request | Track each effect separately. Stop dispatch locally, ignore late replies, show completed changes. |
| Two windows, simultaneous turns, reconnect or stale approval | Bind to user, device, task, target and revision. Recheck focus. Discard old approvals. Never replay uncertain writes. |
| Changed file, unavailable window, unsupported app, locked session | Pause, reobserve or hand off. Undo only with a matching version and reversible operation. |
| Web page or document gives instructions, private content crosses apps | Treat content as data. Preview destination and exact disclosure. Block credentials and sensitive fields. |
| Logout, second tenant, device switch, revoked permission | Clear active context, pending approvals and local caches. Verify isolation including history, files and support reports. |
| Speech, planner or TTS outage | Preserve typed and readable status where available. Never infer approval from silence. |
| Database, ticket store, quota, browser or connector failure | Deny unauthorized or unmetered work. Report which steps remain uncertain. Retry only safe reads with limits. |
| Old desktop, upgrade failure or rollback | Negotiate optional features. Preserve existing controls, disable unsupported writes and keep safety fixes active. |

## Options (at least 2, usually 3)

1. Restyle the existing screen only. Roughly hundreds of renderer lines, no migration or additional calls. Low rollout cost but leaves uncertain writes, weak recovery and no durable workflow.
2. Incrementally replace the experience on the existing runner. First safety patch under 100 source lines, no migration or new calls. Later phases span thousands of lines, optional event fields and local storage, one bounded readback per effect. May add latency and stop tasks earlier. Unobservable apps need manual handoff.
3. Rebuild around continuous remote screen control. Many thousands of lines, new streaming infrastructure, new retention decisions and recurring vision calls. Higher disclosure risk, disrupts existing clients and still needs deterministic checks.

## Decision

Use option 2. Ship independently testable pieces while retaining the current assistant until the replacement passes equivalent tests. Keep continuous capture, unattended sending and unrestricted visual clicks out of the initial release.

## Changes

### 0 — Stop uncertain retries

- [x] [V1](2026-12-20-verified-file-writes.md) verifies dispatched file writes by exact changed range, size and identity. Other action types and planner claims with no dispatched action remain open.

- [x] In server/src/agent/runner.ts end on rejected act or verify, prefer cancellation, hide raw errors and explain how to check before repeating. Retain explicit negative results and existing confirmation flow. No protocol change. Test in agent.test.ts.
- [ ] Follow up on resolved unreadable results, window visibility and missing evidence. Define typed outcomes for completed, partial, unknown and blocked. Require actual device evidence for writes even when a planner says done.

### 1 — Replace the entire desktop experience behind a local flag

- [ ] In agent/src/renderer/App.tsx and components replace particles, mascot and tile home with a quiet workspace. Use a small folded K waveform, ink text on warm white, teal for active input, amber for attention, dark theme and text labels alongside state icons. Use system fonts, 16px body, 44px controls and reduced motion.
- [ ] Login and setup — clear sign-in errors, language, microphone test, cloud disclosure and one harmless spoken tutorial. Ask for screen or file access at the point of use. Preserve existing consent records.
- [ ] Compact mode — a movable, non-focus-stealing strip in main/window.ts showing mic state, current target and Stop. Expand for live transcript and correction. Distinguish muted, listening, thinking, acting, speaking, awaiting approval, offline and uncertain. Never imply recording when inactive.
- [ ] Expanded mode — Today, Activity, Routines and Settings. Today shows one current task, upcoming reminders and a voice or text input. Activity opens step details, evidence and safe recovery. Routines show trigger, steps, destinations, permissions and disable/delete. Empty states offer one working example.
- [ ] Approval panel — show action, target, changed text and consequence. Provide Edit, Cancel and explicit approval with spoken equivalent. Separate permission to view from permission to act. Restore focus without sending keys to the wrong app.
- [ ] Settings and support — voice, shortcut, devices, app access, memory, privacy, model costs, account, diagnostics and help. Retain custom apps, beta switch, BYOK and all eight languages. Provide previewable opt-in reports containing version, platform, timing and error codes only. Exclude audio, paths, prompts, screenshots and tokens. Let users copy a report offline.

### 2 — Make the example work end to end

- [ ] Instrument capture end, transcription, planner, device, check and first audio separately. Add local interruption throughout work, keyboard fallback and explicit correction boundaries. Never treat a correction as approval.
- [ ] In server/src/agent and agent/src/main/agent derive checks from action type. Prefer native file and scheduler results, then browser DOM and accessibility. Verify the changed range and reminder ID. Keep a minimal per-account local record with deletion controls. Reconcile uncertain steps before resuming.
- [ ] Mirror versioned progress in server/src/protocol.ts and agent/src/shared/protocol.ts, session and connection handlers. Expose only narrow events via ipcHandlers.ts, preload/index.ts and renderer/jarvis.d.ts. Never trust renderer identity. Introduce one scoped read-only calendar integration only after the local routine works.

### 3 — Production safeguards and rollout

- [x] Spoken approval expiry across regular tools, screen automation and PC actions. See the December 20 approval window plan. Independent device enforcement and target revalidation remain separate work.

- [ ] Before enabling any new action, test server policy and independent device enforcement. Bind approvals to immutable arguments with expiry and single consumption. Stop on changed target. Test prompt injection, unsafe URLs, path escapes, ambiguous focus and cross-account reads. Keep terminal, payment and password restrictions.
- [ ] Audit refresh rotation, ticket replay, tenant filters, concurrent tasks across replicas, Redis outages, provider quotas and redacted logs. Keep one replica until distributed locking is proven. Document retention/deletion, key rotation, backup restore and incident response. Review installer signing and update integrity.
- [ ] Release to internal testers, then opt-in cohorts per OS. Support triage distinguishes safety incidents, task failures and UX issues. Disable affected actions immediately on unauthorized effects, leakage or duplicate writes. Keep read-only help available. Rehearse rollback with old clients and interrupted tasks.

## Verification

- [x] First red tests in server/src/agent/agent.test.ts — lost write reply must not repeat an append, rejected check must not become done, cancel during verification must win. Mutate the rejection guard in a scratch copy and prove exact restoration.
- [ ] For each later phase start with a failing fixture. Cover false success with no side effect, changed destination, missing window, duplicate request, stale approval and two tenants. Run server/src/ws/server.e2e.test.ts for protocol changes and agent/test for device behavior. Run safety and contract reviews before release.
- [ ] Run npm run verify inside each changed package with isolated credentials. Use disposable profiles, local stores and scripted providers. Record commands, results and exclusions in docs/testing/EVIDENCE.md. No production services or personal screenshots.
- [ ] Exercise real Electron at compact and expanded sizes, keyboard-only, screen reader, 200% scaling, long translations and reduced motion. Compare old flows. Use clean Windows, Linux X11 and Wayland installs, physical mics, echo, background speech and network loss. Keep synthetic and live results separate.
- [ ] Proposed launch gate per supported platform — 50 tasks (10 voice/interrupt, 10 file, 10 browser, 10 reminders and 10 combined), three runs each, at least 135/150 independently verified completions. Count manual rescue and unverified claims as failures. Require zero false success reports, unsafe actions, duplicate effects or tenant leaks in the suite. Measure p50/p95, target local Stop feedback under 250 ms p95 and no new dispatch after Stop. Publish failures alongside successes.

## Risks and open questions

The initial audience, signature routine, visual direction, priority OS and launch thresholds are proposals for user validation. Confirm which daily workflow matters most before building integrations. Determine retention and support staffing before promising response times. A successful suite cannot guarantee universal desktop control.
