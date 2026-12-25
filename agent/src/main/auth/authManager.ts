import { waitForServer } from "./serverAwake.js";
import { memoryId, parseMemoryPage, type MemoryPage } from "../../shared/memories.js";
import { parseActivity, type ActivityItem } from "../../shared/activity.js";
import { parseDailyUsage, type DailyUsage } from "../../shared/dailyUsage.js";
import { getDeviceId, getDeviceName, rotateDeviceId } from "./deviceId.js";
import { isDeviceTakenResponse } from "./deviceConflict.js";
import { loadRefreshToken, saveRefreshToken, clearRefreshToken } from "./tokenStore.js";
import { DEVICE_CAPABILITIES } from "../deviceCapabilities.js";

// Real bug, caught by actually tracing what a packaged build does (not
// assumed): agent/.env is never bundled into a packaged app
// (electron-builder.yml's `files:` only includes dist/**/* and
// package.json), and plain `tsc` doesn't inline env vars at build time —
// editing .env before `npm run package`, as docs/SETUP.md used to say,
// silently did nothing; the shipped installer still fell back to
// localhost, broken for every real user. The fallback below IS the actual
// production default now — this is what "baked in at build time" means in
// practice. Local dev is unaffected: dev's own .env still sets this env var
// explicitly, which still wins over the fallback.
export const SERVER_HTTP_URL = process.env.SERVER_HTTP_URL ?? "https://karvix-server.onrender.com";

// Was hardcoded to "windows" regardless of the actual OS — harmless while
// the client only ran on Windows, but wrong once Linux support landed.
// Matches server/src/auth/routes.ts's credentialsSchema platform enum,
// which has always accepted "linux".
function currentPlatform(): "windows" | "mac" | "linux" {
  if (process.platform === "darwin") return "mac";
  if (process.platform === "linux") return "linux";
  return "windows";
}

interface TokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  language: string;
}

interface Session {
  accessToken: string;
  language: string;
}

// Distinguishes "the server rejected this token" (4xx — it's dead, clear it) from "couldn't reach
// the server" (offline, DNS, 5xx, Render cold start — the token is still good, keep it).
class RefreshError extends Error {
  constructor(readonly rejected: boolean) {
    super(rejected ? "refresh_rejected" : "refresh_unavailable");
  }
}

export type RestoreResult = "restored" | "none" | "unavailable";

// Holds the access token in main-process memory ONLY — it never crosses into the
// renderer, which is the process most likely to ever load anything web-ish later
// (e.g. an OAuth webview). See docs/ARCHITECTURE.md "Auth on the client".
class AuthManager {
  private session: Session | null = null;
  private refreshTimer: NodeJS.Timeout | null = null;
  // Latest rotated refresh token (also persisted via tokenStore).
  private refreshToken: string | null = null;
  // Refresh tokens are single-use and the server revokes the whole device chain if one is presented
  // twice, so two overlapping refreshes (proactive timer + a 401-triggered one) would log the user
  // out. Everything funnels through one in-flight promise.
  private refreshInFlight: Promise<void> | null = null;

  async signup(email: string, password: string): Promise<void> {
    await waitForServer(SERVER_HTTP_URL);
    this.applyTokens(await this.postCredentials("/auth/signup", email, password));
  }

  async login(email: string, password: string): Promise<void> {
    await waitForServer(SERVER_HTTP_URL);
    this.applyTokens(await this.postCredentials("/auth/login", email, password));
  }

  // Called at app startup to silently resume a session from the persisted
  // refresh token, so re-launching the app doesn't force a re-login.
  // "unavailable" keeps the stored token: it used to be deleted on ANY failure, so launching offline
  // (or while Render was waking up) silently logged the user out for good.
  async tryRestoreSession(): Promise<RestoreResult> {
    const refreshToken = loadRefreshToken();
    if (!refreshToken) return "none";
    try {
      await this.refresh(refreshToken);
      return "restored";
    } catch (err) {
      if (err instanceof RefreshError && !err.rejected) return "unavailable";
      clearRefreshToken();
      return "none";
    }
  }

  async logout(): Promise<void> {
    if (this.session) {
      await fetch(`${SERVER_HTTP_URL}/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.session.accessToken}` },
      }).catch(() => undefined);
    }
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.session = null;
    this.refreshToken = null;
    clearRefreshToken();
  }

  isLoggedIn(): boolean {
    return this.session !== null;
  }

  // Defaults to "en" when logged out — matches the server's own User.language
  // default (server/prisma/schema.prisma), so callers never see undefined.
  getLanguage(): string {
    return this.session?.language ?? "en";
  }

  async setLanguage(language: string): Promise<void> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/language`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.session.accessToken}` },
      body: JSON.stringify({ language }),
    });
    if (!res.ok) throw new Error("set_language_failed");
    this.session.language = language;
  }

  async getMemories(after?: unknown, exactId?: string): Promise<MemoryPage> {
    const session = this.session;
    if (!session) throw new Error("not_logged_in");
    const query = exactId ? "?id=" + memoryId(exactId) : after === undefined ? "" : "?after=" + memoryId(after);
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/memories${query}`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!res.ok) throw new Error("memories_unavailable");
    const data = await res.json();
    if (this.session !== session) throw new Error("session_changed");
    return parseMemoryPage(data);
  }

  async forgetMemory(value: unknown, confirm: (text: string) => Promise<boolean>): Promise<boolean> {
    const session = this.session;
    if (!session) throw new Error("not_logged_in");
    const id = memoryId(value);
    const {items} = await this.getMemories(undefined, id);
    if (items.length !== 1 || items[0].id !== id || this.session !== session) throw new Error("memory_changed");
    if (!await confirm(items[0].factText)) return false;
    if (this.session !== session) throw new Error("session_changed");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/memories/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (res.status !== 204 || this.session !== session) throw new Error("forget_memory_failed");
    return true;
  }

  async getActivity(): Promise<ActivityItem[]> {
    const session = this.session;
    if (!session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/activity`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
      cache: "no-store",
    });
    if (!res.ok) throw new Error("activity_unavailable");
    const data = await res.json();
    if (session !== this.session) throw new Error("session_changed");
    return parseActivity(data);
  }

  async getUsage(): Promise<DailyUsage> {
    const session = this.session;
    if (!session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/usage`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!res.ok) throw new Error("usage_unavailable");
    const data = await res.json();
    if (this.session !== session) throw new Error("session_changed");
    return parseDailyUsage(data);
  }

  async getWsTicket(): Promise<string> {
    if (!this.session) throw new Error("not_logged_in");
    const request = () =>
      fetch(`${SERVER_HTTP_URL}/auth/ws-ticket`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.session!.accessToken}` },
      });
    let res = await request();
    if (res.status === 401 && this.refreshToken) {
      // Access token expired (e.g. the laptop slept past its 15-minute TTL) — refresh once and retry.
      await this.refresh(this.refreshToken);
      res = await request();
    }
    if (!res.ok) throw new Error("ws_ticket_failed");
    const data = (await res.json()) as { ticket: string };
    return data.ticket;
  }

  // Optional: the user's own model for the PC agent (providers are a fixed server-side allowlist). The key is sent to the
  // server once and never comes back.
  async getPlannerModel(): Promise<{ providers: { id: string; label: string }[]; current: { provider: string; model: string } | null }> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/planner-model`, { headers: { Authorization: `Bearer ${this.session.accessToken}` } });
    if (!res.ok) throw new Error("get_planner_failed");
    return (await res.json()) as { providers: { id: string; label: string }[]; current: { provider: string; model: string } | null };
  }

  async setPlannerModel(provider: string, model: string, apiKey: string): Promise<void> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/planner-model`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.session.accessToken}` },
      body: JSON.stringify({ provider, model, apiKey }),
    });
    if (!res.ok) throw new Error("set_planner_failed");
  }

  async clearPlannerModel(): Promise<void> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/planner-model`, { method: "DELETE", headers: { Authorization: `Bearer ${this.session.accessToken}` } });
    if (!res.ok) throw new Error("clear_planner_failed");
  }

  async setGroqKey(apiKey: string): Promise<void> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/auth/me/groq-key`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.session.accessToken}` },
      body: JSON.stringify({ apiKey }),
    });
    if (!res.ok) throw new Error("set_groq_key_failed");
  }

  // Used by the take_screenshot_and_describe tool (tools/takeScreenshot.ts) —
  // deliberately not exposed as a generic authenticated-fetch helper, so the
  // access token stays encapsulated in here per this class's own invariant.
  async describeScreenshot(imageDataUri: string): Promise<string> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/vision/describe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.session.accessToken}` },
      body: JSON.stringify({ imageDataUri }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`describe_failed_${res.status}_${body.error ?? "unknown"}`);
    }
    const data = (await res.json()) as { description: string };
    return data.description;
  }

  // Vision fallback: where on this screenshot is <target>? Returns a position as a fraction of the image, or null.
  async locateOnScreen(imageDataUri: string, target: string): Promise<{ x: number; y: number } | null> {
    if (!this.session) throw new Error("not_logged_in");
    const res = await fetch(`${SERVER_HTTP_URL}/vision/locate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.session.accessToken}` },
      body: JSON.stringify({ imageDataUri, target }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(`locate_failed_${res.status}_${body.error ?? "unknown"}`);
    }
    return ((await res.json()) as { location: { x: number; y: number } | null }).location;
  }

  private async postCredentials(path: string, email: string, password: string, retried = false): Promise<TokenResponse> {
    const deviceId = getDeviceId();
    const res = await fetch(`${SERVER_HTTP_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        deviceId,
        deviceName: getDeviceName(),
        platform: currentPlatform(),
        capabilities: DEVICE_CAPABILITIES,
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      // This PC's device id belongs to another account (shared PC). Use a fresh id once and retry.
      if (!retried && isDeviceTakenResponse(res.status, body)) {
        rotateDeviceId();
        return this.postCredentials(path, email, password, true);
      }
      throw new Error(body.error ?? `request_failed_${res.status}`);
    }
    return res.json() as Promise<TokenResponse>;
  }

  private refresh(refreshToken: string): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = (async () => {
      let res: Response;
      try {
        res = await fetch(`${SERVER_HTTP_URL}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
      } catch {
        throw new RefreshError(false); // network error — token still good
      }
      if (!res.ok) throw new RefreshError(res.status >= 400 && res.status < 500 && res.status !== 429);
      this.applyTokens((await res.json()) as TokenResponse);
    })().finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private applyTokens(data: TokenResponse): void {
    this.session = { accessToken: data.accessToken, language: data.language };
    this.refreshToken = data.refreshToken;
    saveRefreshToken(data.refreshToken);
    this.scheduleProactiveRefresh(data.expiresIn);
  }

  // Refresh at ~80% of TTL so refresh is the common path, not just a 401-triggered
  // fallback — the user should almost never see an auth-expired hiccup mid-use.
  // A transient failure used to end the chain (no retry), leaving the access token to expire
  // silently; now it retries with a short backoff until the server actually rejects the token.
  private scheduleProactiveRefresh(expiresInSeconds: number, delayOverrideMs?: number): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    const delayMs = delayOverrideMs ?? expiresInSeconds * 0.8 * 1000;
    this.refreshTimer = setTimeout(() => {
      if (!this.refreshToken) return;
      this.refresh(this.refreshToken).catch((err) => {
        console.error("[auth] proactive refresh failed", err);
        if (err instanceof RefreshError && !err.rejected) this.scheduleProactiveRefresh(expiresInSeconds, 30_000);
      });
    }, delayMs);
  }
}

export const authManager = new AuthManager();
