import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "../db.js";
import { listActivity } from "../tasks/activity.js";
import { signAccessToken } from "./jwt.js";
import { issueRefreshToken, rotateRefreshToken, revokeAllForDevice } from "./refreshTokens.js";
import { issueWsTicket } from "./wsTicket.js";
import { requireAuth, type AuthedRequest } from "./middleware.js";
import { encryptApiKey } from "../crypto.js";
import { env } from "../env.js";
import { SUPPORTED_LANGUAGES } from "../i18n/languages.js";
import { MODEL_NAME, PROVIDER_IDS, PROVIDERS } from "../agent/providers.js";
import { asyncHandler } from "../asyncHandler.js";
import { loginLimiter, signupLimiter, refreshLimiter } from "./authRateLimit.js";

export const authRouter = Router();

// Cost 10 to match real hashes (signup) so the timing is indistinguishable.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("not-a-real-password", 10);

const credentialsSchema = z.object({
  email: z.string().email(),
  // bcrypt only uses the first 72 bytes, and an unbounded password is a free CPU-burn vector.
  password: z.string().min(8).max(128),
  deviceId: z.string().uuid(),
  deviceName: z.string().min(1).max(100),
  platform: z.enum(["windows", "mac", "linux", "android", "ios"]),
  // Tool names this client actually implements — filters which tool schemas the
  // LLM is offered for this connection (see tools/schemas.ts). Defaults to empty
  // (no tools) rather than erroring, so older/other clients degrade to chat-only
  // instead of failing to log in.
  capabilities: z.array(z.string().max(64)).max(32).default([]),
});

/**
 * Registers or refreshes a device for `userId`. Returns false, and changes nothing, when `deviceId`
 * already belongs to another account. Device ids are client-generated UUIDs, so a collision is
 * either corruption or someone presenting another user's id; in both cases the foreign row must
 * not be rewritten (its capabilities decide which tools its owner's sessions are offered).
 *
 * Update is scoped by owner (`updateMany` with `userId`), so the check and the write are one
 * statement. Only when no row matched do we look at whether the id exists under someone else.
 */
export async function upsertDevice(
  userId: string,
  deviceId: string,
  deviceName: string,
  platform: string,
  capabilities: string[]
): Promise<boolean> {
  const owned = await db.device.updateMany({
    where: { id: deviceId, userId },
    data: { lastSeenAt: new Date(), deviceName, platform, capabilities },
  });
  if (owned.count === 1) return true;

  const taken = await db.device.findUnique({ where: { id: deviceId }, select: { id: true } });
  if (taken) return false;

  await db.device.create({ data: { id: deviceId, userId, deviceName, platform, capabilities } });
  return true;
}

const DEVICE_TAKEN = { error: "device_belongs_to_another_account" } as const;

async function issueSessionTokens(userId: string, deviceId: string, language: string) {
  const accessToken = signAccessToken({ userId, deviceId });
  const refresh = await issueRefreshToken(userId, deviceId);
  return { accessToken, refreshToken: refresh.raw, expiresIn: env.jwtAccessTtlSeconds, language };
}

authRouter.post("/signup", signupLimiter, asyncHandler(async (req, res) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
    return;
  }
  const { email, password, deviceId, deviceName, platform, capabilities } = parsed.data;

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ error: "email_already_registered" });
    return;
  }

  // bcryptjs is a pure-JS implementation (no native bindings), meaningfully
  // slower per round than compiled bcrypt — 12 rounds was adding real,
  // reported latency to every signup/login on top of the DB round-trip. 10
  // is still solidly within current security guidance (OWASP's floor) and
  // noticeably faster.
  const passwordHash = await bcrypt.hash(password, 10);
  // A brand-new account cannot legitimately own a device that already exists, so refuse before
  // creating the user (otherwise a rejected signup would leave an orphan account behind).
  const deviceTaken = await db.device.findUnique({ where: { id: deviceId }, select: { id: true } });
  if (deviceTaken) {
    res.status(409).json(DEVICE_TAKEN);
    return;
  }

  const user = await db.user.create({ data: { email, passwordHash } });
  if (!(await upsertDevice(user.id, deviceId, deviceName, platform, capabilities))) {
    res.status(409).json(DEVICE_TAKEN);
    return;
  }

  res.status(201).json(await issueSessionTokens(user.id, deviceId, user.language));
}));

authRouter.post("/login", loginLimiter, asyncHandler(async (req, res) => {
  const parsed = credentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
    return;
  }
  const { email, password, deviceId, deviceName, platform, capabilities } = parsed.data;

  const user = await db.user.findUnique({ where: { email } });
  // Always run a bcrypt compare, even for an unknown email: skipping it made "no such account"
  // measurably faster than "wrong password", letting an attacker enumerate registered emails.
  const passwordOk = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !passwordOk) {
    res.status(401).json({ error: "invalid_credentials" });
    return;
  }

  // Checked after the password, so this response reveals nothing a valid login would not.
  if (!(await upsertDevice(user.id, deviceId, deviceName, platform, capabilities))) {
    res.status(409).json(DEVICE_TAKEN);
    return;
  }
  res.json(await issueSessionTokens(user.id, deviceId, user.language));
}));

authRouter.post("/refresh", refreshLimiter, asyncHandler(async (req, res) => {
  const parsed = z.object({ refreshToken: z.string() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_request" });
    return;
  }

  const rotated = await rotateRefreshToken(parsed.data.refreshToken);
  if (!rotated) {
    res.status(401).json({ error: "refresh_token_invalid" });
    return;
  }

  const user = await db.user.findUnique({ where: { id: rotated.userId }, select: { language: true } });
  const accessToken = signAccessToken({ userId: rotated.userId, deviceId: rotated.deviceId });
  res.json({
    accessToken,
    refreshToken: rotated.issued.raw,
    expiresIn: env.jwtAccessTtlSeconds,
    language: user?.language ?? "en",
  });
}));

// Exchanged for a short-lived, single-use ticket used only to open the WebSocket —
// see auth/wsTicket.ts for why this indirection exists instead of putting the JWT
// directly in the wss:// URL.
authRouter.post(
  "/ws-ticket",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const ticket = await issueWsTicket(req.auth!);
    res.json({ ticket });
  })
);

authRouter.post(
  "/logout",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    await revokeAllForDevice(req.auth!.userId, req.auth!.deviceId);
    res.status(204).end();
  })
);

// BYOK: lets a user supply their own Groq key so the shared daily cap no longer
// applies to them (see rateLimit.ts). Stored encrypted at rest (AES-256-GCM).
authRouter.put(
  "/me/groq-key",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const parsed = z.object({ apiKey: z.string().min(10) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    await db.user.update({
      where: { id: req.auth!.userId },
      data: { groqApiKeyEnc: encryptApiKey(parsed.data.apiKey) },
    });
    res.status(204).end();
  })
);

authRouter.delete(
  "/me/groq-key",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    await db.user.update({ where: { id: req.auth!.userId }, data: { groqApiKeyEnc: null } });
    res.status(204).end();
  })
);

const memoryId = z.string().uuid();
const memoryPageSize = 20;

authRouter.get(
  "/me/activity",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    res.set("Cache-Control", "private, no-store").json(await listActivity(req.auth!.userId));
  })
);

authRouter.get(
  "/me/memories",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const cursor = memoryId.optional().safeParse(req.query.after);
    const target = memoryId.optional().safeParse(req.query.id);
    if (!cursor.success || !target.success || (cursor.data && target.data)) {
      res.status(400).json({ error: "invalid_cursor" });
      return;
    }
    const rows = await db.memoryFact.findMany({
      where: {
        userId: req.auth!.userId,
        ...(cursor.data ? { id: { gt: cursor.data } } : {}),
        ...(target.data ? { id: target.data } : {}),
      },
      select: { id: true, factText: true },
      orderBy: { id: "asc" },
      take: memoryPageSize + 1,
    });
    const items = rows.slice(0, memoryPageSize).map(({id, factText}) => ({id, factText}));
    res.set("Cache-Control", "private, no-store").json({
      items, next: rows.length > memoryPageSize ? items[items.length - 1].id : null,
    });
  })
);

authRouter.delete(
  "/me/memories/:id",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const id = memoryId.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: "invalid_memory_id" });
      return;
    }
    // A single scoped delete avoids an ownership-check race and hides foreign IDs.
    const result = await db.memoryFact.deleteMany({ where: { id: id.data, userId: req.auth!.userId } });
    res.status(result.count === 1 ? 204 : 404).end();
  })
);

authRouter.get(
  "/me/usage",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const row = await db.usageEvent.findUnique({
      where: { userId_day: { userId: req.auth!.userId, day } },
      select: { turnCount: true, groqSttSeconds: true, groqTokensIn: true, groqTokensOut: true },
    });
    res.set("Cache-Control", "private, no-store").json({
      day: day.toISOString().slice(0, 10),
      turnCount: row?.turnCount ?? 0,
      groqSttSeconds: row?.groqSttSeconds ?? 0,
      groqTokensIn: row?.groqTokensIn ?? 0,
      groqTokensOut: row?.groqTokensOut ?? 0,
    });
  })
);

// Optional: the user's OWN model for the PC agent (provider from a fixed allowlist; the key is stored encrypted like the
// Groq BYOK key and never sent back). Groq stays the default and nothing ever switches to this automatically.
authRouter.get(
  "/me/planner-model",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const u = await db.user.findUniqueOrThrow({ where: { id: req.auth!.userId }, select: { plannerProvider: true, plannerModel: true, plannerApiKeyEnc: true } });
    const set = Boolean(u.plannerProvider && u.plannerModel && u.plannerApiKeyEnc);
    res.json({
      providers: PROVIDER_IDS.map((id) => ({ id, label: PROVIDERS[id].label })),
      current: set ? { provider: u.plannerProvider, model: u.plannerModel } : null,
    });
  })
);

authRouter.put(
  "/me/planner-model",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const parsed = z
      .object({ provider: z.enum(PROVIDER_IDS), model: z.string().regex(MODEL_NAME), apiKey: z.string().min(10).max(400) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request" });
      return;
    }
    await db.user.update({
      where: { id: req.auth!.userId },
      data: { plannerProvider: parsed.data.provider, plannerModel: parsed.data.model, plannerApiKeyEnc: encryptApiKey(parsed.data.apiKey) },
    });
    res.status(204).end();
  })
);

authRouter.delete(
  "/me/planner-model",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    await db.user.update({ where: { id: req.auth!.userId }, data: { plannerProvider: null, plannerModel: null, plannerApiKeyEnc: null } });
    res.status(204).end();
  })
);

// See i18n/languages.ts for why this is a fixed 8-language allowlist, not any
// arbitrary string — a language the LLM isn't validated on would silently
// degrade tool-calling reliability with no way to test for it.
authRouter.put(
  "/me/language",
  requireAuth,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const parsed = z.object({ language: z.enum(SUPPORTED_LANGUAGES) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "invalid_request", details: parsed.error.flatten() });
      return;
    }
    await db.user.update({ where: { id: req.auth!.userId }, data: { language: parsed.data.language } });
    res.status(204).end();
  })
);
