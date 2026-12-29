import { randomBytes, randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  advisingActionItems,
  advisingNotes,
  apiTokens,
  appSettings,
  paperReferences,
  papers,
  references,
  researches,
  users,
  zoteroConnections,
} from "@/server/db/schema";
import { createSessionToken, SESSION_COOKIE, sessionCookie } from "@/server/session-token";
import { createTestDatabase } from "./database";

const { cookies } = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock("next/headers", () => ({ cookies }));

const openTestDatabase = createTestDatabase();

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let authMod: typeof import("@/server/auth");
let cryptoMod: typeof import("@/server/crypto");
let rootMod: typeof import("@/server/api/root");
let loadersMod: typeof import("@/server/loaders/workspace");

let ownerId = "";
let researchId = "";
const researchSlug = "perf-study";
let paperId = "";
let validCookieValue = "";

beforeAll(async () => {
  database = await openTestDatabase();
  authMod = await import("@/server/auth");
  cryptoMod = await import("@/server/crypto");
  rootMod = await import("@/server/api/root");
  loadersMod = await import("@/server/loaders/workspace");
});

beforeEach(async () => {
  const { db } = database;
  await db.batch([
    db.delete(paperReferences),
    db.delete(advisingActionItems),
    db.delete(advisingNotes),
    db.delete(papers),
    db.delete(references),
    db.delete(researches),
    db.delete(apiTokens),
    db.delete(zoteroConnections),
    db.delete(appSettings),
    db.delete(users),
  ]);

  ownerId = randomUUID();
  researchId = randomUUID();
  paperId = randomUUID();
  const refId = randomUUID();
  const noteId = randomUUID();

  await db.insert(users).values({
    id: ownerId,
    email: "perf@example.test",
    name: "Perf Owner",
    passwordHash: "scrypt$unused",
    role: "owner",
    sessionVersion: 1,
  });
  await db.insert(appSettings).values({ key: "idleTimeoutMinutes", value: 30 });
  await db.insert(researches).values({
    id: researchId,
    slug: researchSlug,
    title: "Perf Study",
    abstract: cryptoMod.encryptString("Abstract text", "researches.abstract"),
    status: "active",
    isPrimaryFocus: true,
  });
  await db.insert(papers).values({
    id: paperId,
    researchId,
    title: "Perf Paper",
  });
  await db.insert(references).values({
    id: refId,
    title: "Perf Reference",
  });
  await db.insert(paperReferences).values({
    paperId,
    referenceId: refId,
    inSotaTable: true,
    sotaOrder: 1,
    relevanceNotes: cryptoMod.encryptString("Relevant", "paperReferences.relevanceNotes"),
  });
  await db.insert(advisingNotes).values({
    id: noteId,
    researchId,
    paperId,
    sessionDate: "2026-10-15",
    title: cryptoMod.encryptString("Sync meeting", "advisingNotes.title"),
    summary: cryptoMod.encryptString("Summary", "advisingNotes.summary"),
  });
  await db.insert(advisingActionItems).values({
    advisingNoteId: noteId,
    researchId,
    title: cryptoMod.encryptString("Check metrics", "advisingActionItems.title"),
    status: "open",
  });

  const token = createSessionToken({ userId: ownerId, email: "perf@example.test", sv: 1 });
  const header = await sessionCookie(token);
  validCookieValue = header.split(";", 1)[0]!.slice(SESSION_COOKIE.length + 1);
  cookies.mockResolvedValue({
    get: (name: string) =>
      name === SESSION_COOKIE ? { name, value: validCookieValue } : undefined,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function countDbRoundTrips<T>(fn: () => Promise<T>): Promise<{ result: T; rpcs: number }> {
  let rpcs = 0;
  const origExecute = database.client.execute.bind(database.client);
  const origBatch = database.client.batch.bind(database.client);
  const execSpy = vi.spyOn(database.client, "execute").mockImplementation((...args) => {
    rpcs += 1;
    return origExecute(...args);
  });
  const batchSpy = vi.spyOn(database.client, "batch").mockImplementation((...args) => {
    rpcs += 1;
    return origBatch(...args);
  });
  try {
    const result = await fn();
    return { result, rpcs };
  } finally {
    execSpy.mockRestore();
    batchSpy.mockRestore();
  }
}

function createWebCaller() {
  return rootMod.appRouter.createCaller({
    db: database.db,
    headers: new Headers(),
    responseHeaders: new Headers(),
    auth: {
      type: "web_session",
      userId: ownerId,
      email: "perf@example.test",
      sv: 1,
      lastActivity: Date.now(),
      idleTimeoutMinutes: 30,
    },
    sessionToken: null,
  });
}

describe("single-round-trip query batching guards", () => {
  it("validates web sessions and runs core read procedures in 1 DB round-trip each", async () => {
    const token = createSessionToken({ userId: ownerId, email: "perf@example.test", sv: 1 });
    const sessionCheck = await countDbRoundTrips(() => authMod.validateWebSession(token));
    expect(sessionCheck.result).toMatchObject({ userId: ownerId, idleTimeoutMinutes: 30 });
    expect(sessionCheck.rpcs).toBe(1);

    const caller = createWebCaller();

    const listResearches = await countDbRoundTrips(() => caller.research.list({ status: "all" }));
    expect(listResearches.result.items).toHaveLength(1);
    expect(listResearches.result.items[0]).toMatchObject({ paperCount: 1, openActionCount: 1 });
    expect(listResearches.rpcs).toBe(1);

    const overview = await countDbRoundTrips(() => caller.security.getOverview());
    expect(overview.result.researchCount).toBe(1);
    expect(overview.rpcs).toBe(1);

    const zoteroStatus = await countDbRoundTrips(() => caller.zotero.status());
    expect(zoteroStatus.result.connected).toBe(false);
    expect(zoteroStatus.rpcs).toBe(1);

    const library = await countDbRoundTrips(() => caller.reference.listLibrary({}));
    expect(library.result.items).toHaveLength(1);
    expect(library.result.items[0]?.linkedPaperCount).toBe(1);
    expect(library.rpcs).toBe(1);

    const paperRefs = await countDbRoundTrips(() => caller.reference.listForPaper({ paperId }));
    expect(paperRefs.result).toHaveLength(1);
    expect(paperRefs.rpcs).toBe(1);

    const notes = await countDbRoundTrips(() => caller.advising.listNotes({ researchId }));
    expect(notes.result).toHaveLength(1);
    expect(notes.result[0]?.paperTitle).toBe("Perf Paper");
    expect(notes.result[0]?.actionItems).toHaveLength(1);
    expect(notes.rpcs).toBe(1);

    const actions = await countDbRoundTrips(() =>
      caller.advising.listActions({ researchId, includeDone: true }),
    );
    expect(actions.result.items).toHaveLength(1);
    expect(actions.result.counts.openTotal).toBe(1);
    expect(actions.rpcs).toBe(1);
  });

  it("loads every workspace route in 1 batched DB round-trip and redirects revoked sessions", async () => {
    const shell = await countDbRoundTrips(() => loadersMod.loadWorkspaceShell());
    expect(shell.result.initialResearches).toHaveLength(1);
    expect(shell.rpcs).toBe(1);

    const dashboard = await countDbRoundTrips(() => loadersMod.loadDashboardPageData());
    expect(dashboard.result.items[0]).toMatchObject({ paperCount: 1, openActionCount: 1 });
    expect(dashboard.rpcs).toBe(1);

    const library = await countDbRoundTrips(() => loadersMod.loadLibraryPageData(50));
    expect(library.result.initialData.items).toHaveLength(1);
    expect(library.rpcs).toBe(1);

    const settings = await countDbRoundTrips(() => loadersMod.loadSettingsPageData());
    expect(settings.result.initialOverview.researchCount).toBe(1);
    expect(settings.rpcs).toBe(1);

    const research = await countDbRoundTrips(() =>
      loadersMod.loadResearchWorkspacePageData(researchSlug),
    );
    expect(research.result.initialPaperItems).toHaveLength(1);
    expect(research.result.notes).toHaveLength(1);
    expect(research.result.actions).toHaveLength(1);
    expect(research.rpcs).toBe(1);

    const paper = await countDbRoundTrips(() =>
      loadersMod.loadPaperWorkspacePageData(researchSlug, paperId),
    );
    expect(paper.result.paper.title).toBe("Perf Paper");
    expect(paper.result.paperRefs).toHaveLength(1);
    expect(paper.rpcs).toBe(1);

    // Revoke session version -> loader rejects with NEXT_REDIRECT before returning any data
    await database.db
      .update(users)
      .set({ sessionVersion: 2, passwordHash: randomBytes(16).toString("hex") });
    await expect(loadersMod.loadDashboardPageData()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/login?locked=1;307;",
    });
  });
});
