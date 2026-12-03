import { execFileSync, spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { TRPCClientError } from "@trpc/client";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRisetKitClient } from "../agent/client";
import { advisingActionItems, advisingNotes, apiTokens, researches, users } from "@/server/db/schema";
import { createSessionToken, sessionCookie } from "@/server/session-token";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();

const EXPECTED_MCP_TOOLS = [
  "get_context",
  "list_researches",
  "get_research",
  "upsert_research",
  "set_primary_focus",
  "list_artifacts",
  "upsert_artifact",
  "delete_artifact",
  "list_papers",
  "get_paper",
  "upsert_paper",
  "set_proposed_row",
  "update_sota_columns",
  "list_paper_references",
  "search_library_references",
  "upsert_reference",
  "merge_references",
  "link_reference",
  "unlink_reference",
  "update_paper_reference",
  "list_zotero_collections",
  "sync_zotero_collection",
  "push_reference_to_zotero",
  "list_advising_notes",
  "add_advising_note",
  "update_advising_note",
  "list_open_actions",
  "add_action_item",
  "update_action_status",
].sort();

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let rootMod: typeof import("@/server/api/root");
let trpcMod: typeof import("@/server/api/trpc");
let passwordMod: typeof import("@/server/password");

let server: ReturnType<typeof createServer> | null = null;
let serverUrl = "";
let ownerId = "";
let primaryResearchId = "";
let tokenId = "";
let apiTokenSecret = "";
const TOKEN_LABEL = "Local CLI Bridge";

function runAsyncNode(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("node", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Timed out running node ${args.join(" ")}: stderr=${stderr}`));
    }, 15_000);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}
function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      results.push(full);
    }
  }
  return results;
}

async function readBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

async function handleNodeRequest(req: IncomingMessage, res: ServerResponse) {
  const url = `http://127.0.0.1${req.url ?? "/"}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else if (typeof value === "string") {
      headers.set(key, value);
    }
  }

  const body = await readBody(req);
  const request = new Request(url, {
    method: req.method ?? "GET",
    headers,
    body: body ? Buffer.from(body) : undefined,
  });

  const response = await fetchRequestHandler({
    endpoint: "/api/trpc",
    req: request,
    router: rootMod.appRouter,
    createContext: () => trpcMod.createTRPCContext({ headers: request.headers }),
  });

  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const payload = Buffer.from(await response.arrayBuffer());
  res.end(payload);
}

beforeAll(async () => {
  database = await openTestDatabase();
  rootMod = await import("@/server/api/root");
  trpcMod = await import("@/server/api/trpc");
  passwordMod = await import("@/server/password");

  execFileSync("pnpm", ["build:agent"], {
    cwd: process.cwd(),
    stdio: "pipe",
    timeout: 60_000,
  });

  server = createServer((req, res) => {
    void handleNodeRequest(req, res).catch((error: unknown) => {
      res.statusCode = 500;
      res.end(error instanceof Error ? error.message : "Internal server error");
    });
  });

  await new Promise<void>((resolve) => {
    server!.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  serverUrl = `http://127.0.0.1:${addr.port}`;
}, 90_000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server!.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

beforeEach(async () => {
  await database.db.delete(advisingActionItems);
  await database.db.delete(advisingNotes);
  await database.db.delete(apiTokens);
  await database.db.delete(researches);
  await database.db.delete(users);

  ownerId = randomUUID();
  await database.db.insert(users).values({
    id: ownerId,
    name: "Research Owner",
    email: "bridge-owner@example.test",
    passwordHash: await passwordMod.hashPassword(randomBytes(24).toString("hex")),
    role: "owner",
    sessionVersion: 1,
  });

  const sessionTok = createSessionToken({
    userId: ownerId,
    email: "bridge-owner@example.test",
    sv: 1,
  });
  const cookie = (await sessionCookie(sessionTok)).split(";", 1)[0]!;
  const ctx = await trpcMod.createTRPCContext({
    headers: new Headers({ cookie, "x-real-ip": "192.0.2.50" }),
  });
  const caller = rootMod.appRouter.createCaller(ctx);

  const createdToken = await caller.security.createToken({ label: TOKEN_LABEL });
  tokenId = createdToken.id;
  apiTokenSecret = createdToken.token;

  const createdResearch = await caller.research.create({
    title: "Rainfall Forecast ML",
    slug: "rainfall-forecast-ml",
    abstract: "Spatio-temporal transformer evaluation for regional rainfall.",
    keywords: ["rainfall", "transformer"],
    status: "active",
    isPrimaryFocus: true,
    sourceDocUrl: "https://docs.google.com/document/d/example-rain",
  });
  primaryResearchId = createdResearch.id;
});

describe("Agent bridge build, CLI, MCP parity, and token boundaries", () => {
  it("builds standalone ESM bundles with shebangs and zero runtime src/ imports", () => {
    const cliOut = readFileSync("dist/agent/cli/index.js", "utf8");
    const mcpOut = readFileSync("dist/agent/mcp/index.js", "utf8");
    expect(cliOut.startsWith("#!/usr/bin/env node\n")).toBe(true);
    expect(mcpOut.startsWith("#!/usr/bin/env node\n")).toBe(true);

    const agentFiles = collectTsFiles("agent");
    expect(agentFiles.length).toBeGreaterThanOrEqual(20);
    for (const file of agentFiles) {
      const content = readFileSync(file, "utf8");
      const matches = [...content.matchAll(/import\s+(type\s+)?[^;]*?\s+from\s+["'](@\/[^"']+)["']/g)];
      for (const match of matches) {
        expect(match[1]).toBeTruthy();
        expect(match[2]).toBe("@/server/api/root");
      }
    }
  });

  it("runs CLI context and idempotent advising add, flipping apiTokens.lastUsedAt", async () => {
    const cliEnv = {
      ...process.env,
      RISETKIT_URL: serverUrl,
      RISETKIT_TOKEN: apiTokenSecret,
    };

    const [beforeToken] = await database.db
      .select({ lastUsedAt: apiTokens.lastUsedAt })
      .from(apiTokens)
      .where(eq(apiTokens.id, tokenId));
    expect(beforeToken?.lastUsedAt).toBeNull();

    const contextRun = await runAsyncNode(["dist/agent/cli/index.js", "context"], cliEnv);
    expect(contextRun.status).toBe(0);
    expect(contextRun.stderr).toBe("");
    expect(contextRun.stdout).toContain("Rainfall Forecast ML");
    expect(contextRun.stdout).toContain("rainfall-forecast-ml");

    const [afterToken] = await database.db
      .select({ lastUsedAt: apiTokens.lastUsedAt })
      .from(apiTokens)
      .where(eq(apiTokens.id, tokenId));
    expect(afterToken?.lastUsedAt).toBeInstanceOf(Date);

    const advisingArgs = [
      "dist/agent/cli/index.js",
      "advising",
      "add",
      "--research",
      "rainfall-forecast-ml",
      "--date",
      "2026-10-14",
      "--title",
      "Baseline ablation meeting",
      "--advisor",
      "Dr. Lee",
      "--decision",
      "Adopt 6-hour lag window",
      "--actions-json",
      JSON.stringify([
        { title: "Run ablation with humidity features", dueDate: "2026-10-21" },
        { title: "Check validation RMSE", status: "in_progress" },
      ]),
      "--client-request-id",
      "cli-recap-001",
      "--json",
    ];

    const firstAdd = await runAsyncNode(advisingArgs, cliEnv);
    expect(firstAdd.status).toBe(0);
    const firstJson = JSON.parse(firstAdd.stdout) as { id: string; deduplicated: boolean };
    expect(firstJson.deduplicated).toBe(false);

    const secondAdd = await runAsyncNode(advisingArgs, cliEnv);
    expect(secondAdd.status).toBe(0);
    const secondJson = JSON.parse(secondAdd.stdout) as { id: string; deduplicated: boolean };
    expect(secondJson.deduplicated).toBe(true);
    expect(secondJson.id).toBe(firstJson.id);

    const notes = await database.db
      .select()
      .from(advisingNotes)
      .where(eq(advisingNotes.researchId, primaryResearchId));
    expect(notes).toHaveLength(1);
    expect(notes[0]?.createdVia).toBe("api_token");
    expect(notes[0]?.actorLabel).toBe(TOKEN_LABEL);

    const actions = await database.db
      .select()
      .from(advisingActionItems)
      .where(eq(advisingActionItems.researchId, primaryResearchId));
    expect(actions).toHaveLength(2);
    expect(actions.every((item) => item.createdVia === "api_token" && item.actorLabel === TOKEN_LABEL)).toBe(true);
  });

  it("exposes all 29 MCP tools cleanly over stdio and executes get_context + add_advising_note", async () => {
    const transport = new StdioClientTransport({
      command: "node",
      args: ["dist/agent/mcp/index.js"],
      env: {
        ...process.env,
        RISETKIT_URL: serverUrl,
        RISETKIT_TOKEN: apiTokenSecret,
      },
      stderr: "pipe",
    });

    let stderrOutput = "";
    transport.stderr?.on("data", (chunk: Buffer) => {
      stderrOutput += chunk.toString();
    });

    const client = new Client({ name: "agent-bridge-test", version: "0.1.0" });
    await client.connect(transport);

    try {
      const listed = await client.listTools();
      const toolNames = listed.tools.map((tool) => tool.name).sort();
      expect(toolNames).toEqual(EXPECTED_MCP_TOOLS);

      const contextResult = await client.callTool({
        name: "get_context",
        arguments: {},
      });
      expect(contextResult.isError).toBeFalsy();
      const contextText = (contextResult.content as Array<{ type: string; text?: string }>)
        .map((part) => part.text ?? "")
        .join("\n");
      expect(contextText).toContain("Rainfall Forecast ML");

      const noteResult = await client.callTool({
        name: "add_advising_note",
        arguments: {
          slug: "rainfall-forecast-ml",
          sessionDate: "2026-10-15",
          title: "MCP recap note",
          decisions: ["Freeze baseline hyperparams"],
          actionItems: [{ title: "Prepare dataset card" }],
          clientRequestId: "mcp-recap-001",
        },
      });
      expect(noteResult.isError).toBeFalsy();

      const notes = await database.db
        .select()
        .from(advisingNotes)
        .where(eq(advisingNotes.researchId, primaryResearchId));
      expect(notes).toHaveLength(1);
      expect(notes[0]?.createdVia).toBe("api_token");
      expect(notes[0]?.actorLabel).toBe(TOKEN_LABEL);
    } finally {
      await transport.close();
    }

    expect(stderrOutput).toBe("");
  });

  it("rejects Bearer API token calls to web-only procedures with FORBIDDEN", async () => {
    const client = createRisetKitClient({
      url: serverUrl,
      token: apiTokenSecret,
      source: "env",
      configPath: "",
    });

    await expect(
      client.research.delete.mutate({
        id: primaryResearchId,
        confirmSlug: "rainfall-forecast-ml",
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof TRPCClientError && (err.data as { code?: string })?.code === "FORBIDDEN",
    );

    await expect(client.security.createToken.mutate({ label: "Escalated Token" })).rejects.toSatisfy(
      (err: unknown) => err instanceof TRPCClientError && (err.data as { code?: string })?.code === "FORBIDDEN",
    );
  });
});
