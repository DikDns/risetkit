import { createHash, timingSafeEqual } from "node:crypto";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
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

export type ValidatedWebSession = {
  userId: string;
  email: string;
  sv: number;
  lastActivity: number;
  idleTimeoutMinutes: number;
};

export function parseIdleTimeoutSetting(raw: unknown): number {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return DEFAULT_IDLE_TIMEOUT_MINUTES;
    }
  }
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : DEFAULT_IDLE_TIMEOUT_MINUTES;
}

export async function getIdleTimeoutMinutes() {
  const [setting] = await db
    .select({ value: appSettings.value })
    .from(appSettings)
    .where(eq(appSettings.key, "idleTimeoutMinutes"))
    .limit(1);
  return parseIdleTimeoutSetting(setting?.value);
}

export function buildWebSessionCheckQuery(userId: string) {
  return db
    .select({
      sessionVersion: users.sessionVersion,
      idleTimeoutRaw: sql<string | null>`(SELECT ${appSettings.value} FROM ${appSettings} WHERE ${appSettings.key} = 'idleTimeoutMinutes' LIMIT 1)`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
}

export function resolveValidatedWebSession(
  token: SessionToken,
  row: { sessionVersion: number; idleTimeoutRaw: string | null } | undefined,
): ValidatedWebSession | null {
  if (row?.sessionVersion !== token.sv) return null;
  const idleTimeoutMinutes = parseIdleTimeoutSetting(row.idleTimeoutRaw);
  if (isSessionExpired(token, idleTimeoutMinutes, Date.now())) {
    return null;
  }
  return {
    userId: token.userId,
    email: token.email,
    sv: token.sv,
    lastActivity: token.lastActivity,
    idleTimeoutMinutes,
  };
}

export async function validateWebSession(token: SessionToken | null): Promise<ValidatedWebSession | null> {
  if (!token) return null;
  const [row] = await buildWebSessionCheckQuery(token.userId);
  return resolveValidatedWebSession(token, row);
}

export const getVerifiedSessionToken = cache(async (): Promise<{ hasCookie: boolean; token: SessionToken | null }> => {
  const cookie = (await cookies()).get(SESSION_COOKIE);
  if (!cookie) return { hasCookie: false, token: null };
  return { hasCookie: true, token: await verifySessionToken(cookie.value) };
});

export async function requireVerifiedSessionToken(): Promise<SessionToken> {
  const { hasCookie, token } = await getVerifiedSessionToken();
  if (!hasCookie) redirect(LOGIN_PATH);
  if (!token) redirect(LOCKED_LOGIN_PATH);
  return token;
}

export const requireWebSession = cache(async (): Promise<ValidatedWebSession> => {
  const token = await requireVerifiedSessionToken();
  const session = await validateWebSession(token);
  if (!session) redirect(LOCKED_LOGIN_PATH);
  return session;
});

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
