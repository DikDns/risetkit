import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { env } from "@/env";
import { db } from "./db";
import { loginAttempts } from "./db/schema";

const windowMs = 15 * 60_000;
const maxFailures = 5;

function normalizeIp(ip: string) {
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6 || ip.includes("%")) return null;

  const canonical = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  const [head, tail] = canonical.split("::");
  const leading = head ? head.split(":") : [];
  const trailing = tail ? tail.split(":") : [];
  const groups = tail === undefined ? leading : [
    ...leading, ...Array<string>(8 - leading.length - trailing.length).fill("0"), ...trailing,
  ];
  if (groups.slice(0, 6).join(":") === "0:0:0:0:0:ffff") {
    const bytes = Buffer.from(groups.slice(6).map((group) => group.padStart(4, "0")).join(""), "hex");
    return Array.from(bytes).join(".");
  }
  return `${groups.slice(0, 4).join(":")}::/64`;
}

export function hashClientIp(headers: Headers) {
  let ip: string | null = null;
  if (env.TRUST_PROXY === "true") {
    for (const header of ["x-vercel-forwarded-for", "x-real-ip"]) {
      ip = normalizeIp(headers.get(header)?.split(",", 1)[0].trim() ?? "");
      if (ip) break;
    }
  }
  // shortcut: requests without a trusted source IP share one bucket, enable TRUST_PROXY behind a trusted proxy.
  return createHash("sha256").update(env.AUTH_SECRET).update("\0").update(ip ?? "unknown").digest("hex");
}

export async function getLoginLock(ipHash: string, now = new Date()) {
  const [attempt] = await db.select({ lockedUntil: loginAttempts.lockedUntil }).from(loginAttempts)
    .where(and(eq(loginAttempts.ipHash, ipHash), gt(loginAttempts.lockedUntil, now))).limit(1);
  return attempt?.lockedUntil ?? null;
}

export async function recordLoginFailure(ipHash: string, now = new Date()) {
  const currentWindow = sql`${loginAttempts.windowStartAt} > ${now.getTime() - windowMs} AND ${loginAttempts.lockedUntil} IS NULL`;
  const nextCount = sql`CASE WHEN ${currentWindow} THEN ${loginAttempts.failedCount} + 1 ELSE 1 END`;
  const [attempt] = await db.insert(loginAttempts).values({ ipHash, failedCount: 1, windowStartAt: now })
    .onConflictDoUpdate({
      target: loginAttempts.ipHash,
      set: {
        failedCount: nextCount,
        windowStartAt: sql`CASE WHEN ${currentWindow} THEN ${loginAttempts.windowStartAt} ELSE ${now.getTime()} END`,
        lockedUntil: sql`CASE WHEN ${nextCount} >= ${maxFailures} THEN ${now.getTime() + windowMs} ELSE NULL END`,
      },
      setWhere: or(isNull(loginAttempts.lockedUntil), lte(loginAttempts.lockedUntil, now)),
    }).returning({ lockedUntil: loginAttempts.lockedUntil });
  return attempt ? attempt.lockedUntil : getLoginLock(ipHash, now);
}

export async function resetLoginFailures(ipHash: string, now = new Date()) {
  const [deleted] = await db.delete(loginAttempts).where(and(
    eq(loginAttempts.ipHash, ipHash), or(isNull(loginAttempts.lockedUntil), lte(loginAttempts.lockedUntil, now)),
  )).returning({ ipHash: loginAttempts.ipHash });
  return deleted ? null : getLoginLock(ipHash, now);
}

export class LoginRateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(until: Date) {
    super("Too many sign-in attempts. Try again later.");
    this.retryAfterSeconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
  }
}
