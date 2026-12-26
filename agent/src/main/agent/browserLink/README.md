# agent/src/main/agent/browserLink

**Purpose.** Connects the running app to the Karvix browser extension (`src/extension`) without opening a network port.

| File | Responsibility |
|---|---|
| `link.ts` | The app's socket (Unix socket or Windows pipe), the token check, and `ask()`. |
| `nativeHost.ts` | Started by the browser; passes messages between the extension and the socket. Copied to `userData/browser-link/host.js`, so it must stay one self-contained file. |
| `install.ts` | At every start: writes the helper, its launcher and the extension folder, and registers the helper for each installed browser (per user, no admin rights). |
| `extensionId.ts` | Allowed extension ids. |

## Invariants & gotchas
- The token is new at every app start and readable only by this user. Both ends prove they know it before anything is passed on.
- An AppImage runs from a temporary mount, so the launcher points at `$APPIMAGE`.
- Several browser profiles can be connected: a new task uses the one touched last and stays with it.
- Snap and Flatpak browsers keep their settings elsewhere and are not registered.
