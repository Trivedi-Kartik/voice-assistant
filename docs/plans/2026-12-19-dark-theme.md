# Theme choice and assistant reply backgrounds

## Goal
Give Karvix one consistent dark theme across startup, account screens, home and panels. Make both speakers' messages distinct.

## Facts checked
- `head -125 agent/src/renderer/voiceHome.css` lines 76–79 override the reply with transparent paint. Lines 97–118 set a light palette.
- `cat agent/src/renderer/main.tsx` lines 1–8 mount React after both stylesheets. `head -35 agent/src/renderer/components/Landscape.tsx` shows hardcoded daytime SVG colors.
- `cat agent/src/renderer/components/ConversationView.tsx` lines 20–27 use separate classes for each speaker.

## Options and decision
1. OS media query alone, about 50 lines. No manual choice.
2. A local Light / Dark / System selector, about 120 lines. Choose this to keep the existing light default and enable system tracking. Use CSS variables for shared surfaces, a nighttime landscape and distinct message bubbles. No backend requests or migration.

## Cases and rollback
Apply before React renders. Support all eight locales, narrow screens, long turns, system changes, invalid or unavailable storage, repeated selection and account switching. Preference belongs to the local renderer profile. On storage errors use the session choice. Removing the selector and theme styles leaves a harmless unused key.

## Verification
Fail Chrome tests on missing selector and transparent background first. Check light/dark screens, persistence, system changes, reply contrast and wrapping, Vite build, desktop verify and isolated Linux Electron. Record limits.
