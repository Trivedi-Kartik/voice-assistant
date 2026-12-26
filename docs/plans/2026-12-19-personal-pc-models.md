# Plan: Personal PC model keys (2026-12-19)

## Goal
Keep free shared voice access and let pilot users choose a separate Groq PC model. Prevent accidental reuse of a draft key across providers.

## Facts checked
- `sed -n '201,267p' agent/src/renderer/components/SettingsPanel.tsx` lines 233–260 render the server list and only change provider ID, retaining the key and model.
- `rg -n 'planner|PROVIDER' server/src/auth/routes.ts` lines 209–244 expose IDs and model metadata, encrypt on save and clear all fields on reset.
- `sed -n '51,102p' server/src/agent/providers.ts` lines 51–57 do not disable redirects. The allowlist at 11–19 lacks Groq. [Groq compatibility](https://console.groq.com/docs/openai) documents the fixed endpoint.
- `rg -n 'apiKey|selectPlanner' server/src/ws/session.ts` lines 394–410,604,735 separate voice/chat and PC selection. Live limits, quality and provider availability unverified.

## Cases
Default or old server, loaded personal model, empty draft, malformed model, failed save, reset, change provider, pending edits, redirected request, expired key, quota rejection, concurrent accounts and rollback. Never send a previous draft key to another provider. No live key tests.

## Options (at least 2, usually 3)
1. Add a single provider row. No new calls or migration but stale drafts and redirects remain.
2. Also isolate drafts, disclose scope and provider costs in all locales and reject redirects. Tens of source lines, same request count and schema. A switch requires re-entry. Provider redirects become errors.
3. Replace all voice and chat routing. Hundreds of lines plus new consent and quota semantics, possibly additional inference calls. Defer until quality and privacy tests exist.

## Decision
Choose 2. Reuse encrypted storage and the existing compatible adapter. Keep shared Groq as default, no automatic failover on provider errors. A personal PC key does not remove voice limits.

## Changes
- [x] Server providers.ts and selection tests. Append Groq, preserving old list order.
- [x] Renderer SettingsPanel, dictionaries and isolated Chrome test. Clear model/key/status on provider change and freeze fields during saves.
- [x] Document behavior. Roll back the UI first and retain support for saved Groq IDs on servers until users reset them.

## Verification
- [x] Red first for Groq selection, fixed URL, redirect policy and stale draft. Check saved payload, reset and provider failure. Run npm run verify in both packages with fixture configuration. Mutate redirect and draft clearing in scratch copies. Record results and safety review.
- [ ] Manual live account, translated layout and packaged app tests deferred until isolated pilot.

## Risks and open questions
Existing partially configured records default to Groq. Do not roll back to servers unaware of a saved provider. User-chosen models need tool support. Pricing and privacy vary. Review general chat BYOK separately.
