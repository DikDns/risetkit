import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "./db";
import { apiTokens, appSettings, users } from "./db/schema";
import { SESSION_COOKIE, verifySessionToken, type SessionToken } from "./session-token";

export async function getIdleTimeoutMinutes() {
  const [setting] = await db.select({ value: appSettings.value }).from(appSettings)
    .where(eq(appSettings.key, "idleTimeoutMinutes")).limit(1);
  const value = setting?.value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 30;
}

export async function validateWebSession(token: SessionToken | null) {
  if (!token) return null;
  const { userId, email, sv, lastActivity, exp } = token;
  const [user] = await db.select({ sessionVersion: users.sessionVersion }).from(users)
    .where(eq(users.id, userId)).limit(1);
  if (user?.sessionVersion !== sv) return null;

  const idleTimeoutMinutes = await getIdleTimeoutMinutes();
  const now = Date.now();
  if (now >= exp * 1000 || (idleTimeoutMinutes !== 0 && now - lastActivity >= idleTimeoutMinutes * 60_000)) {
    return null;
  }
  return { userId, email, sv, lastActivity, idleTimeoutMinutes };
}

export async function requireWebSession() {
  const cookie = (await cookies()).get(SESSION_COOKIE);
  if (!cookie) redirect("/login");
  const session = await validateWebSession(await verifySessionToken(cookie.value));
  if (!session) redirect("/login?locked=1");
  return session;
}

export async function authenticateApiToken(authorization: string) {
  const rawToken = /^Bearer (rsk_[0-9a-f]{40})$/i.exec(authorization)?.[1];
  if (!rawToken) return null;

  const tokenHash = createHash("sha256").update(rawToken).digest();
  const [token] = await db.select().from(apiTokens)
    .where(and(eq(apiTokens.tokenHash, tokenHash.toString("hex")), isNull(apiTokens.revokedAt))).limit(1);
  if (!token || !timingSafeEqual(tokenHash, Buffer.from(token.tokenHash, "hex"))) return null;

  const now = new Date();
  const cutoff = new Date(now.getTime() - 60_000);
  if (!token.lastUsedAt || token.lastUsedAt < cutoff) {
    await db.update(apiTokens).set({ lastUsedAt: now }).where(and(
      eq(apiTokens.id, token.id), isNull(apiTokens.revokedAt),
      or(isNull(apiTokens.lastUsedAt), lt(apiTokens.lastUsedAt, cutoff)),
    ));
  }
  return { type: "api_token" as const, userId: token.userId, tokenId: token.id, tokenPrefix: token.tokenPrefix, tokenLabel: token.label };
}
