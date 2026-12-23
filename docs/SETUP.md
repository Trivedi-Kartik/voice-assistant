# Setup Guide

## 1. Prerequisites

- Node.js 24 LTS (`node -v`) for both packages, matching the deployment image and desktop CI
- A free [Groq API key](https://console.groq.com/keys)
- A free [Neon](https://neon.tech) Postgres database (pooled connection string)
- A free [Upstash](https://upstash.com) Redis database
- Windows 10/11 or Linux for running the client (platform-specific tool
  implementations live in `*.win.ts` / `*.linux.ts` files under
  `agent/src/main/tools/`; `control_media` is Windows-only)

## 2. Backend setup

```bash
cd server
npm install
cp .env.example .env
```

Fill in `.env`:
```
GROQ_API_KEY=your_groq_key
DATABASE_URL=postgresql://...   # Neon pooled connection string
REDIS_URL=rediss://...          # Upstash Redis URL
JWT_SECRET=some_long_random_string  # generate a real one, see below — never reuse the dev placeholder
BYOK_ENCRYPTION_KEY=            # base64-encoded 32 random bytes, see below
DAILY_TURN_CAP=25
SENTRY_DSN=                     # optional — error monitoring, free tier at sentry.io; leave blank to skip
GOOGLE_TTS_API_KEY=             # optional — natural voice (Google Chirp 3 HD); blank = local voice. See docs/PC_CONTROL_PLAN.md §4
```

Generate `JWT_SECRET` (any long random string works — this is one easy way):
```bash
openssl rand -base64 48
```

Generate `BYOK_ENCRYPTION_KEY`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Run the database migration, then start the server:
```bash
npx prisma migrate dev
npm run dev
```
You should see `[server] listening on :8080 (HTTP + WS on /ws)`. Keep this running.

## 3. Client setup (new terminal)

```bash
cd agent
npm install
cp .env.example .env   # defaults to the local backend — fine for dev
npm run dev
```

An Electron window opens. Accept the consent screen, sign up with any
email/password (this hits your local backend), then either press
**Ctrl+Shift+Space** or click the mic button to start/stop recording — both
trigger the exact same toggle, so they can't get out of sync with each other.
Try: *"Open Chrome and search top JavaScript frameworks 2026."*

## 4. Packaging the client for distribution

```bash
cd agent
npm run package
```
Produces a signed-or-not NSIS installer (Windows) and an AppImage (Linux) in
`agent/release/` via `electron-builder` (see `electron-builder.yml`).
Auto-update checks GitHub Releases (`electron-updater`) — point
`publish.owner`/`publish.repo` at your actual repo before shipping. Without a
code-signing certificate, Windows SmartScreen will warn on first run;
acceptable for early/invited users, revisit before a broader launch.

**Linux: the AppImage cannot be launched by a plain double-click yet.**
Confirmed by testing directly: Chromium's sandbox needs its bundled
`chrome-sandbox` helper to be root-owned with the setuid bit (mode 4755), but
an AppImage extracts to a per-run temp directory at the *invoking user's*
permissions, every time — there is no way to bake correct root ownership into
a portable AppImage, and no in-app code fix works either, since the check
happens in Chromium's native startup before any of the app's own JavaScript
runs (confirmed by testing `app.commandLine.appendSwitch` and
`ELECTRON_DISABLE_SANDBOX` from inside the app — neither works; both run too
late). This is a known, general Electron+AppImage+Linux limitation, not a
Karvix-specific bug.

For now, invited testers need to launch it from a terminal:
```bash
chmod +x Karvix-*.AppImage
./Karvix-*.AppImage --no-sandbox
```
If that's too much friction for a broader set of testers later, the real fix
is switching (or adding) a `.deb`/`.rpm` target — those run a root-privileged
install step that *can* set `chrome-sandbox`'s permissions correctly, which
an AppImage structurally cannot do.

## 5. Deploying the backend

Hosted on [Render](https://render.com)'s free tier — confirmed card-free and
supports WebSocket connections on the free plan (an active WS connection
counts as activity, so it won't spin the service down mid-conversation).
Switched from an earlier Fly.io plan once Fly's current signup/billing policy
couldn't be confirmed as genuinely free without a card (see
`docs/CHANGELOG.md`).

1. Push this repo to GitHub (Render deploys from a connected repo, not a
   local CLI push).
2. In the Render dashboard: **New → Blueprint**, connect this repo. Render
   detects `render.yaml` at the repo root and proposes the `karvix-server`
   web service (Docker, `server/` as its root directory, free plan,
   Singapore region).
3. Render prompts you once, during this Blueprint creation step, for every
   secret marked `sync: false` in `render.yaml`: `GROQ_API_KEY`,
   `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `BYOK_ENCRYPTION_KEY`, and
   optionally `SENTRY_DSN`. Never commit real values for these — `render.yaml`
   only carries the key names.
4. Deploy. Render gives you a `https://karvix-server.onrender.com`-style URL
   (or whatever it ends up naming the service) once live.

Then update the production fallback URLs baked into the client source —
`agent/src/main/auth/authManager.ts`'s `SERVER_HTTP_URL` and
`agent/src/main/ws/connection.ts`'s `SERVER_WS_URL` — to that URL
(`https://...` / `wss://...`) before building the installer for real users.

(Editing the packaged client's `.env` does **not** work for this — verified
by tracing the actual compiled output: `.env` is never bundled into a
packaged app, and plain `tsc` doesn't inline env vars at build time, so a
packaged build always falls through to these two hardcoded defaults
regardless of what `.env` says. `.env` only affects `npm run dev`.)

Free tier spins the service down after 15 minutes of idle — same "~1-2s cold
start on the first message after a quiet period" trade-off the original Fly
plan was designed around, so no other change was needed to accommodate it.

## Troubleshooting

| Problem | Likely cause / fix |
|---|---|
| Electron window stuck on "Connecting…" | Backend isn't running, or `.env`'s `SERVER_HTTP_URL`/`SERVER_WS_URL` don't match where it's actually running. |
| Signup/login fails immediately | Check `DATABASE_URL` is reachable and `npx prisma migrate dev` has been run. |
| "You've hit today's free limit" right away | `DAILY_TURN_CAP` may be set too low for testing, or Redis wasn't cleared between test runs — bump the cap in `.env` for local dev. |
| No transcript after speaking | Check `GROQ_API_KEY` is valid in `server/.env` and check the server terminal for errors. |
| "Open Chrome" does nothing | The app name isn't in the whitelist — see `agent/src/main/tools/appRegistry.ts`. |
| No sound on reply | Check Windows isn't blocking audio permissions/output device for Electron. |
| Mic not captured | Windows Settings → Privacy → Microphone → allow desktop apps (the app also surfaces a direct link to this when it detects the mic is blocked). |
| Linux AppImage crashes instantly with "SUID sandbox helper binary... not configured correctly" | Expected — see "Packaging" step 4 above. Launch it with `./Karvix-*.AppImage --no-sandbox` from a terminal instead of double-clicking. |
| `[session] findRelevantMemories failed` with `ERR_DLOPEN_FAILED` on `onnxruntime_binding.node` | `onnxruntime-node`'s native addon is missing a dependency DLL — almost always the Microsoft Visual C++ Redistributable (x64) isn't installed. Install it, restart your terminal, and if it still fails do a clean `server/node_modules` reinstall (antivirus sometimes strips files post-install). Non-fatal either way — the voice/tool loop keeps working, only memory recall is degraded until fixed (see `server/src/memory/embeddings.ts`). |
| "Play/pause/volume" does nothing | `control_media` shells out to `powershell.exe -Command`. If Group Policy blocks inline `-Command` execution (rare, usually only on locked-down corporate machines), it'll fail silently to the user as "Couldn't control media playback." Check `agent/src/main/tools/controlMedia.ts`'s script runs manually in a PowerShell prompt. |
| Reminder never showed | `set_reminder` is client-local (see `docs/ARCHITECTURE.md`) — it only fires if the Electron app was running (tray counts) at the time. Also check Windows Settings → System → Notifications hasn't blocked notifications for the app; without that permission, `Notification.isSupported()`/`.show()` won't visibly alert you even though the reminder still gets marked fired. |

## Adding a new app to the whitelist

Open `agent/src/main/tools/appRegistry.ts` and add an entry, e.g.:
```ts
vscode: { openCommand: "code", processName: "Code.exe" },
```
Omit `processName` if the app shouldn't be force-closable (see the file's
own comments — e.g. File Explorer). This keeps the security model intact —
the LLM can only ever request an app **name**, never an arbitrary path or
command.
