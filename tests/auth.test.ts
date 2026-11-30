import { createHash, randomBytes, scryptSync } from "node:crypto";
import { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { accessLogs, apiTokens, appSettings, loginAttempts, users } from "@/server/db/schema";
import { SESSION_COOKIE, verifySessionToken } from "@/server/session-token";
import { createTestDatabase, runScript } from "./database";

const { cookies } = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies }));

const origin = "https://workspace.example.test";
const owner = { name: "Test Owner", email: "owner@example.test", password: randomBytes(24).toString("hex") };
const ip = "192.0.2.1";
const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let trpc: typeof import("@/app/api/trpc/[trpc]/route");
let requireWebSession: typeof import("@/server/auth").requireWebSession;
let workspaceLayout: typeof import("@/app/(app)/layout").default;
let middleware: typeof import("@/middleware").middleware;

beforeAll(async () => {
  database = await openTestDatabase();
  trpc = await import("@/app/api/trpc/[trpc]/route");
  ({ requireWebSession } = await import("@/server/auth"));
  ({ default: workspaceLayout } = await import("@/app/(app)/layout"));
  ({ middleware } = await import("@/middleware"));
});

beforeEach(async () => {
  const { db } = database;
  await db.batch([db.delete(users), db.delete(loginAttempts), db.delete(appSettings), db.delete(accessLogs)]);
  setRequestCookie();
});

afterEach(() => vi.useRealTimers());

function procedure(path: string, headers: HeadersInit = {}, input?: object) {
  const url = `${origin}/api/trpc/${path}`;
  if (input) {
    const requestHeaders = new Headers(headers);
    requestHeaders.set("Content-Type", "application/json");
    return trpc.POST(new Request(url, {
      method: "POST", headers: requestHeaders, body: JSON.stringify({ json: input }),
    }));
  }
  return trpc.GET(new Request(url, { headers }));
}

function login(credentials: { email: string; password: string } = owner, address = ip) {
  return procedure("auth.login", { "x-real-ip": address }, credentials);
}

async function expectError(response: Response, status: number, code: string, data = {}) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  await expect(response.json()).resolves.toMatchObject({ error: { json: { data: { code, ...data } } } });
}

function cookiePair(response: Response) {
  const values = response.headers.getSetCookie();
  expect(values).toHaveLength(1);
  expect(values[0]).toMatch(new RegExp(`^${SESSION_COOKIE}=[^;]+;`));
  expect(values[0]).toContain("HttpOnly");
  return values[0].split(";", 1)[0];
}

function setRequestCookie(cookie?: string) {
  cookies.mockResolvedValue({
    get: (name: string) => name === SESSION_COOKIE && cookie
      ? { name, value: cookie.slice(SESSION_COOKIE.length + 1) }
      : undefined,
  });
}

function redirectTo(destination: string) {
  return { digest: `NEXT_REDIRECT;replace;${destination};307;` };
}

async function createOwner() {
  const { hashPassword } = await import("@/server/password");
  const { name, email, password } = owner;
  const [user] = await database.db.insert(users).values({
    name, email, passwordHash: await hashPassword(password),
  }).returning();
  return user;
}

function expectScrypt(password: string, stored: string) {
  expect(stored).toMatch(/^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  const [, salt, key] = stored.split("$");
  expect(scryptSync(password, Buffer.from(salt, "hex"), 64).toString("hex")).toBe(key);
}

it("creates and updates the owner via seed-owner, stores native scrypt, and revokes existing sessions", async () => {
  const { db } = database;
  expect(await db.select().from(users)).toEqual([]);
  expect(runScript("seed-owner", owner)).toContain("Owner created.");
  const [initial] = await db.select().from(users);
  expect(initial).toMatchObject({ email: owner.email, name: owner.name, sessionVersion: 1, role: "owner" });
  expect(initial.passwordChangedAt).toBeInstanceOf(Date);
  expectScrypt(owner.password, initial.passwordHash);

  const signedIn = await login();
  expect(signedIn.status).toBe(200);
  const cookie = cookiePair(signedIn);
  setRequestCookie(cookie);
  await expect(requireWebSession()).resolves.toMatchObject({ userId: initial.id, sv: 1 });

  const next = { name: "Updated Owner", email: "updated@example.test", password: randomBytes(24).toString("hex") };
  expect(runScript("seed-owner", next)).toContain("Owner updated.");
  const updated = await db.select().from(users);
  expect(updated).toEqual([expect.objectContaining({
    id: initial.id, email: next.email, name: next.name, sessionVersion: 2, role: "owner",
  })]);
  expect(updated[0].passwordChangedAt!.getTime()).toBeGreaterThan(initial.passwordChangedAt!.getTime());
  expectScrypt(next.password, updated[0].passwordHash);
  await expect(requireWebSession()).rejects.toMatchObject(redirectTo("/login?locked=1"));
  await expectError(await procedure("auth.me", { cookie }), 401, "UNAUTHORIZED");
  await expectError(await login({ email: next.email, password: owner.password }), 401, "UNAUTHORIZED");
  expect((await login(next)).status).toBe(200);
}, 40_000);

it("locks on the fifth failure in 15 minutes, shares an IPv6 /64 and unlocks at expiry", async () => {
  await createOwner();
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const windowMs = 15 * 60_000;
  const first = "2001:db8:31:5::1";
  const sameSubnet = "2001:0db8:0031:0005:abcd::2";
  const differentSubnet = "2001:db8:31:6::1";
  const invalid = { email: owner.email, password: randomBytes(24).toString("hex") };

  for (let attempt = 0; attempt < 4; attempt++) {
    await expectError(await login(invalid, first), 401, "UNAUTHORIZED");
  }
  vi.setSystemTime(start + windowMs - 1);
  await expectError(await login(invalid, sameSubnet), 429, "TOO_MANY_REQUESTS", { retryAfterSeconds: 900 });
  await expectError(await login(owner, first), 429, "TOO_MANY_REQUESTS");
  expect((await login(owner, differentSubnet)).status).toBe(200);

  const expiry = start + 2 * windowMs - 1;
  vi.setSystemTime(expiry - 1);
  await expectError(await login(owner, sameSubnet), 429, "TOO_MANY_REQUESTS", { retryAfterSeconds: 1 });
  vi.setSystemTime(expiry);
  expect((await login(owner, sameSubnet)).status).toBe(200);
  expect(await database.db.select().from(loginAttempts)).toEqual([]);

  const rateLimited = await database.db.select().from(accessLogs).where(eq(accessLogs.action, "login_rate_limited"));
  expect(rateLimited).toHaveLength(3);
  expect(new Set(rateLimited.map((row) => row.ipHash)).size).toBe(1);
});

it("starts a new failure window once the previous 15 minutes elapse", async () => {
  await createOwner();
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const invalid = { email: owner.email, password: randomBytes(24).toString("hex") };
  for (let attempt = 0; attempt < 4; attempt++) {
    await expectError(await login(invalid), 401, "UNAUTHORIZED");
  }
  vi.setSystemTime(start + 15 * 60_000);
  await expectError(await login(invalid), 401, "UNAUTHORIZED");
  expect(await database.db.select().from(loginAttempts)).toEqual([
    expect.objectContaining({ failedCount: 1, windowStartAt: new Date(), lockedUntil: null }),
  ]);
});

it("renews the password-changing browser and rejects both prior cookies on private access", async () => {
  const initial = await createOwner();
  vi.useFakeTimers({ toFake: ["Date"] });
  const first = cookiePair(await login());
  vi.setSystemTime(Date.now() + 1_000);
  const second = cookiePair(await login());
  expect(second).not.toBe(first);
  expect((await procedure("auth.me", { cookie: second })).status).toBe(200);

  vi.setSystemTime(Date.now() + 61_000);
  const newPassword = randomBytes(24).toString("hex");
  const changed = await procedure("auth.changePassword", { cookie: first }, {
    currentPassword: owner.password, newPassword,
  });
  expect(changed.status).toBe(200);
  const renewed = cookiePair(changed);
  const [user] = await database.db.select().from(users);
  expect(user).toMatchObject({ sessionVersion: initial.sessionVersion + 1, passwordChangedAt: new Date() });
  expectScrypt(newPassword, user.passwordHash);
  await expect(verifySessionToken(renewed.slice(SESSION_COOKIE.length + 1)))
    .resolves.toMatchObject({ sv: user.sessionVersion, lastActivity: Date.now() });

  for (const cookie of [first, second]) {
    await expectError(await procedure("auth.me", { cookie }), 401, "UNAUTHORIZED");
    setRequestCookie(cookie);
    await expect(workspaceLayout({ children: null })).rejects.toMatchObject(redirectTo("/login?locked=1"));
  }

  setRequestCookie(renewed);
  await expect(requireWebSession()).resolves.toMatchObject({ userId: user.id, sv: user.sessionVersion });
  const profile = await procedure("auth.me", { cookie: renewed });
  expect(profile.status).toBe(200);
  expect(profile.headers.get("cache-control")).toBe("no-store");
  expect(profile.headers.has("set-cookie")).toBe(false);
});

it("blocks missing, idle and expired cookies in the private workspace", async () => {
  const user = await createOwner();
  const path = "/dashboard?sample=1";
  await expect(requireWebSession()).rejects.toMatchObject(redirectTo("/login"));
  const anonymous = await middleware(new NextRequest(`${origin}${path}`));
  expect(anonymous.status).toBe(307);
  const redirect = new URL(anonymous.headers.get("location")!);
  expect(redirect.pathname).toBe("/login");
  expect(redirect.searchParams.get("next")).toBe(path);

  await database.db.insert(appSettings).values({ key: "idleTimeoutMinutes", value: 2 });
  vi.useFakeTimers({ toFake: ["Date"] });
  const start = Date.now();
  const cookie = cookiePair(await login());
  setRequestCookie(cookie);
  vi.setSystemTime(start + 2 * 60_000 - 1);
  await expect(requireWebSession()).resolves.toMatchObject({ userId: user.id, idleTimeoutMinutes: 2 });

  vi.setSystemTime(start + 2 * 60_000);
  const edgeAccepted = await middleware(new NextRequest(`${origin}${path}`, { headers: { cookie } }));
  expect(edgeAccepted.headers.get("x-middleware-next")).toBe("1");
  await expect(requireWebSession()).rejects.toMatchObject(redirectTo("/login?locked=1"));
  await expect(workspaceLayout({ children: null })).rejects.toMatchObject(redirectTo("/login?locked=1"));

  await database.db.update(appSettings).set({ value: 0 }).where(eq(appSettings.key, "idleTimeoutMinutes"));
  await expect(requireWebSession()).resolves.toMatchObject({ userId: user.id, idleTimeoutMinutes: 0 });
  vi.setSystemTime(start + 7 * 24 * 60 * 60_000);
  await expect(requireWebSession()).rejects.toMatchObject(redirectTo("/login?locked=1"));
  const expired = await middleware(new NextRequest(`${origin}${path}`, { headers: { cookie } }));
  expect(expired.status).toBe(307);
  expect(new URL(expired.headers.get("location")!).searchParams.get("locked")).toBe("1");
});

it("rejects a valid Bearer on a web-only procedure and persists throttled token use", async () => {
  const user = await createOwner();
  const raw = `rsk_${randomBytes(20).toString("hex")}`;
  const { db } = database;
  const [token] = await db.insert(apiTokens).values({
    userId: user.id, label: "Sample Agent", tokenPrefix: raw.slice(0, 10),
    tokenHash: createHash("sha256").update(raw).digest("hex"),
  }).returning();
  expect(token.lastUsedAt).toBeNull();

  const headers = { authorization: `Bearer ${raw}` };
  const lastUsed = async () => {
    const [row] = await db.select({ lastUsedAt: apiTokens.lastUsedAt }).from(apiTokens).where(eq(apiTokens.id, token.id));
    return row.lastUsedAt;
  };
  vi.useFakeTimers({ toFake: ["Date"] });
  const firstUse = new Date();
  await expectError(await procedure("auth.me", headers), 403, "FORBIDDEN");
  expect(await lastUsed()).toEqual(firstUse);

  vi.setSystemTime(firstUse.getTime() + 59_999);
  await expectError(await procedure("auth.me", headers), 403, "FORBIDDEN");
  expect(await lastUsed()).toEqual(firstUse);

  vi.setSystemTime(firstUse.getTime() + 60_001);
  await expectError(await procedure("auth.me", headers), 403, "FORBIDDEN");
  expect(await lastUsed()).toEqual(new Date());

  const cookie = cookiePair(await login());
  const profile = await procedure("auth.me", { cookie });
  expect(profile.status).toBe(200);
  expect(profile.headers.get("cache-control")).toBe("no-store");
  await expect(profile.json()).resolves.toMatchObject({ result: { data: { json: { userId: user.id } } } });
});

it("prunes 551 audit rows to the newest 500 by timestamp and rowid", async () => {
  const { client, db } = database;
  const { writeAuditLog } = await import("@/server/audit");
  await client.execute(`
    WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM seq WHERE n < 549)
    INSERT INTO access_logs (id, actor_type, action, created_at)
      SELECT 'log-' || n, 'anonymous', 'login_failed', CASE WHEN n = 549 THEN 0 ELSE 1 END FROM seq
  `);
  await writeAuditLog({ actorType: "anonymous", action: "login_failed" });
  expect(await db.$count(accessLogs)).toBe(550);
  await writeAuditLog({ actorType: "anonymous", action: "login_rate_limited" });
  expect(await db.$count(accessLogs)).toBe(500);
  const { rows } = await client.execute("SELECT id FROM access_logs WHERE id LIKE 'log-%' ORDER BY rowid");
  expect(rows.map(({ id }) => id)).toEqual(Array.from({ length: 498 }, (_, i) => `log-${i + 51}`));
  expect(await db.$count(accessLogs, and(
    eq(accessLogs.actorType, "anonymous"), eq(accessLogs.action, "login_rate_limited"),
  ))).toBe(1);
});
