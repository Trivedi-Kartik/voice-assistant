# Shared Karvix icon

## Goal and facts
One recognizable mark for the desktop, tray and conversation. `cat agent/src/renderer/components/KarvixMark.tsx` lines 2–5 use thin overlapping strokes. `rg -n icon agent/electron-builder.yml agent/src/main/tray/trayMenu.ts` shows the separate 1024px build/icon.png. `head -20 agent/src/main/window.ts` has no explicit window icon.

## Options
1. Change only JSX, about ten lines. Leaves old launcher and tray artwork.
2. Draw a bolder K and a four-point spark in the existing palette. Export the same component to the builder PNG using existing esbuild and Chrome. About 60 lines. Choose this to avoid new dependencies, keep the tray path and cover the window.

## Cases
Check 16, 32 and 1024 pixels, transparent corners, dark/light surfaces, multiple marks on screen, dev and packaged paths. No network at runtime. Revert source and generated PNG together.

## Verification
Fail a pixel comparison against current PNG first. Generate the new icon, compare again and inspect multiple sizes. Run desktop verify and isolated Electron. Windows installer and actual taskbar appearance remain manual.
