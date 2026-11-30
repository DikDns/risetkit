import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { beforeAll, expect, it } from "vitest";
import { createTestDatabase, runScript } from "./database";

const openTestDatabase = createTestDatabase();

beforeAll(async () => {
  await openTestDatabase();
});

it("excludes private dashboard output from raw production responses after password change and reseed", async () => {
  const owner = { email: "nav-owner@example.test", name: "Test Owner", password: randomBytes(24).toString("hex") };
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production" };
  runScript("seed-owner", owner);
  execFileSync("pnpm", ["build"], { env, timeout: 180_000, stdio: "inherit" });

  const next = spawn("pnpm", ["start", "--hostname", "127.0.0.1", "--port", "0"], {
    env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(next, "close");
  let output = "";
  try {
    const origin = await new Promise<string>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Production server did not start: ${output}`)), 20_000);
      next.on("error", reject);
      next.on("close", (code) => {
        clearTimeout(timeout);
        reject(new Error(`Production server exited (${code}): ${output}`));
      });
      next.stderr.on("data", (chunk: Buffer) => { output += chunk.toString(); });
      next.stdout.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        const url = /Local:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1];
        if (url && output.includes("Ready in")) {
          clearTimeout(timeout);
          resolve(url);
        }
      });
    });

    function request(path: string, options?: RequestInit) {
      return fetch(origin + path, { redirect: "manual", signal: AbortSignal.timeout(10_000), ...options });
    }

    async function session(method: string, input: object, cookie?: string) {
      const response = await request(`/api/trpc/auth.${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) },
        body: JSON.stringify({ json: input }),
      });
      expect(response.status).toBe(200);
      const [value] = response.headers.getSetCookie();
      expect(value).toMatch(/^risetkit_session=/);
      return value.split(";", 1)[0];
    }

    const privateCopy = "No research projects yet";
    async function expectLocked(cookie: string, reason: string) {
      const response = await request("/dashboard", { headers: { cookie } });
      expect(response.status).toBe(307);
      expect(new URL(response.headers.get("location")!, origin).href).toBe(`${origin}/login?locked=1`);
      // Inspect the complete redirect body, including embedded React Server Component data.
      const body = await response.text();
      expect.soft(body.includes(privateCopy), `Redirect serialized the private dashboard after ${reason}`).toBe(false);
    }

    const credentials = { email: owner.email, password: owner.password };
    const first = await session("login", credentials);
    const second = await session("login", credentials);
    expect(first).not.toBe(second);
    const before = await request("/dashboard", { headers: { cookie: second } });
    expect(before.status).toBe(200);
    expect(await before.text()).toContain(privateCopy);

    const renewed = await session("changePassword", {
      currentPassword: owner.password, newPassword: randomBytes(24).toString("hex"),
    }, first);
    const fresh = await request("/dashboard", { headers: { cookie: renewed } });
    expect(fresh.status).toBe(200);
    expect(await fresh.text()).toContain(privateCopy);

    await expectLocked(first, "password change");
    await expectLocked(second, "password change");

    runScript("seed-owner", { ...owner, password: randomBytes(24).toString("hex") });
    await expectLocked(renewed, "reseed");
  } finally {
    if (next.pid && next.exitCode === null && next.signalCode === null) process.kill(-next.pid, "SIGTERM");
    await closed;
  }
}, 240_000);
