# Plan: Keyboard navigation in desktop panels (2026-12-19)

## Goal
Reach a specific setting quickly on small screens and prevent Tab from reaching controls behind an open panel.

## Facts checked
- `rg -n 'section|label|Title|heading|onClose|select|input' agent/src/renderer/components/SettingsPanel.tsx` lines 110–319 contain eight sections including the conditional planner section. Language and general key labels lack field associations.
- `sed -n '304,376p' agent/src/renderer/App.tsx` mounts overlays alongside working microphone controls. Settings and Help close via React state, while Automation uses the existing cancel handler.
- `rg -n 'settings-panel|help-panel' agent/eval/ui-e2e.js` verifies opacity and locates the bottom Close button. Keep its name and position.

## Cases
All languages and narrow screens, missing provider list, unsaved key, repeat jumps, keyboard focus and return, Escape from nested automation, repeated open/close, cancellation and logout. No new permissions, data, device commands or service calls.

## Options (at least 2, usually 3)
1. Filter cards by text. About 80 lines and more translations. Hidden controls can interrupt editing and tempt indexing of private values.
2. Use a native section selector and modal dialog. About 90 lines with localized labels. All sections remain mounted and existing selectors continue working. Requires a browser that supports showModal, present in the desktop runtime.

## Decision
Choose 2. Keep the picker outside the scroll region. Move focus only to a heading. Use native modal focus management, with Escape closing ordinary panels and never hiding a running automation. Roll back the changes as one renderer slice.

## Changes
- [x] Update Settings, Help and Automation containers and the shared stylesheet. Add localized navigation and connect labels.

## Verification
- [x] Before changes prove missing dialog semantics and picker. Run Chrome checks for focus, navigation, preserved drafts and automation, desktop verify, renderer build and isolated Electron checks. Log limitations.

## Risks and open questions
Desktop keyboard navigation can vary by OS. No live credentials or real automation in these tests.
