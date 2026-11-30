import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { env } from "@/env";
import { db } from "@/server/db";
import { loginAttempts } from "@/server/db/schema";

const MS_PER_SECOND = 1_000;
const LOGIN_WINDOW_MS = 15 * 60 * MS_PER_SECOND;
const MAX_LOGIN_FAILURES = 5;
const TRUSTED_IP_HEADERS = ["x-vercel-forwarded-for", "x-real-ip"] as const;
const UNKNOWN_CLIENT_IP = "unknown";
const IPV6_GROUP_COUNT = 8;
const IPV6_SUBNET_PREFIX_GROUPS = 4;
const IPV4_MAPPED_PREFIX = "0:0:0:0:0:ffff";
const IPV4_MAPPED_PREFIX_GROUPS = 6;

function expandIpv6Groups(ip: string): string[] {
  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const leading = head ? head.split(":") : [];
  const trailing = tail ? tail.split(":") : [];
  if (tail === undefined) return leading;
  const zeroFill = Array<string>(IPV6_GROUP_COUNT - leading.length - trailing.length).fill("0");
  return [...leading, ...zeroFill, ...trailing];
}

function extractMappedIpv4(groups: string[]): string | null {
  if (groups.slice(0, IPV4_MAPPED_PREFIX_GROUPS).join(":") !== IPV4_MAPPED_PREFIX) {
    return null;
  }
  const hex = groups
    .slice(IPV4_MAPPED_PREFIX_GROUPS)
    .map((group) => group.padStart(4, "0"))
    .join("");
  return Array.from(Buffer.from(hex, "hex")).join(".");
}

function normalizeIp(ip: string): string | null {
  const version = isIP(ip);
  if (version === 4) return ip;
  if (version !== 6 || ip.includes("%")) return null;

  const groups = expandIpv6Groups(ip);
  return extractMappedIpv4(groups) ?? `${groups.slice(0, IPV6_SUBNET_PREFIX_GROUPS).join(":")}::/64`;
}

function extractTrustedClientIp(headers: Headers): string | null {
  if (env.TRUST_PROXY !== "true") return null;
  for (const header of TRUSTED_IP_HEADERS) {
    const rawValue = headers.get(header)?.split(",", 1)[0].trim() ?? "";
    const normalized = normalizeIp(rawValue);
    if (normalized) return normalized;
  }
  return null;
}

function isUnlockedCondition(now: Date) {
  return or(isNull(loginAttempts.lockedUntil), lte(loginAttempts.lockedUntil, now));
}

export function hashClientIp(headers: Headers) {
  const clientIp = extractTrustedClientIp(headers) ?? UNKNOWN_CLIENT_IP;
  return createHash("sha256").update(env.AUTH_SECRET).update("\0").update(clientIp).digest("hex");
}

export async function getLoginLock(ipHash: string, now = new Date()) {
  const [attempt] = await db
    .select({ lockedUntil: loginAttempts.lockedUntil })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.ipHash, ipHash), gt(loginAttempts.lockedUntil, now)))
    .limit(1);
  return attempt?.lockedUntil ?? null;
}

export async function recordLoginFailure(ipHash: string, now = new Date()) {
  const nowMs = now.getTime();
  const inCurrentWindow = sql`${loginAttempts.windowStartAt} > ${nowMs - LOGIN_WINDOW_MS} AND ${loginAttempts.lockedUntil} IS NULL`;
  const nextCount = sql`CASE WHEN ${inCurrentWindow} THEN ${loginAttempts.failedCount} + 1 ELSE 1 END`;

  const [attempt] = await db
    .insert(loginAttempts)
    .values({ ipHash, failedCount: 1, windowStartAt: now })
    .onConflictDoUpdate({
      target: loginAttempts.ipHash,
      set: {
        failedCount: nextCount,
        windowStartAt: sql`CASE WHEN ${inCurrentWindow} THEN ${loginAttempts.windowStartAt} ELSE ${nowMs} END`,
        lockedUntil: sql`CASE WHEN ${nextCount} >= ${MAX_LOGIN_FAILURES} THEN ${nowMs + LOGIN_WINDOW_MS} ELSE NULL END`,
      },
      setWhere: isUnlockedCondition(now),
    })
    .returning({ lockedUntil: loginAttempts.lockedUntil });

  return attempt ? attempt.lockedUntil : getLoginLock(ipHash, now);
}

export async function resetLoginFailures(ipHash: string, now = new Date()) {
  const [deleted] = await db
    .delete(loginAttempts)
    .where(and(eq(loginAttempts.ipHash, ipHash), isUnlockedCondition(now)))
    .returning({ ipHash: loginAttempts.ipHash });
  return deleted ? null : getLoginLock(ipHash, now);
}

export class LoginRateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(until: Date) {
    super("Too many sign-in attempts. Try again later.");
    this.retryAfterSeconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / MS_PER_SECOND));
  }
}
