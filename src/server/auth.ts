import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { apiTokens, appSettings, users } from "@/server/db/schema";
import { SESSION_COOKIE, verifySessionToken, type SessionToken } from "@/server/session-token";

const DEFAULT_IDLE_TIMEOUT_MINUTES = 30;
const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60_000;
const API_TOKEN_LAST_USED_THROTTLE_MS = 60_000;
const BEARER_API_TOKEN_PATTERN = /^Bearer (rsk_[0-9a-f]{40})$/i;
const LOGIN_PATH = "/login";
const LOCKED_LOGIN_PATH = "/login?locked=1";

function isSessionExpired(token: SessionToken, idleTimeoutMinutes: number, now: number): boolean {
  if (now >= token.exp * MS_PER_SECOND) return true;
  return idleTimeoutMinutes !== 0 && now - token.lastActivity >= idleTimeoutMinutes * MS_PER_MINUTE;
}

async function touchApiTokenLastUsed(tokenId: string, lastUsedAt: Date | null) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - API_TOKEN_LAST_USED_THROTTLE_MS);
  if (lastUsedAt && lastUsedAt >= cutoff) return;

  await db
    .update(apiTokens)
    .set({ lastUsedAt: now })
    .where(and(
      eq(apiTokens.id, tokenId),
      isNull(apiTokens.revokedAt),
      or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, cutoff)),
    ));
}

export async function getIdleTimeoutMinutes() {
  const [setting] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "idleTimeoutMinutes"))
    .limit(1);
  const value = setting?.value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : DEFAULT_IDLE_TIMEOUT_MINUTES;
}

export async function validateWebSession(token: SessionToken | null) {
  if (!token) return null;
  const { userId, email, sv, lastActivity } = token;
  const [user] = await db
    .select({ sessionVersion: users.sessionVersion })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (user?.sessionVersion !== sv) return null;

  const idleTimeoutMinutes = await getIdleTimeoutMinutes();
  if (isSessionExpired(token, idleTimeoutMinutes, Date.now())) {
    return null;
  }
  return { userId, email, sv, lastActivity, idleTimeoutMinutes };
}

export async function requireWebSession() {
  const cookie = (await cookies()).get(SESSION_COOKIE);
  if (!cookie) redirect(LOGIN_PATH);
  const session = await validateWebSession(await verifySessionToken(cookie.value));
  if (!session) redirect(LOCKED_LOGIN_PATH);
  return session;
}

export async function authenticateApiToken(authorization: string) {
  const rawToken = BEARER_API_TOKEN_PATTERN.exec(authorization)?.[1];
  if (!rawToken) return null;

  const tokenHash = createHash("sha256").update(rawToken).digest();
  const [token] = await db
    .select()
    .from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, tokenHash.toString("hex")), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!token || !timingSafeEqual(tokenHash, Buffer.from(token.tokenHash, "hex"))) {
    return null;
  }

  await touchApiTokenLastUsed(token.id, token.lastUsedAt);
  return {
    type: "api_token" as const,
    userId: token.userId,
    tokenId: token.id,
    tokenPrefix: token.tokenPrefix,
    tokenLabel: token.label,
  };
}
