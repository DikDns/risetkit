import { createHash, randomBytes } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  accessLogs,
  apiTokens,
  appSettings,
  paperReferences,
  papers,
  references,
  researches,
  users,
  zoteroConnections,
  zoteroSyncState,
} from "@/server/db/schema";
import { createSessionToken, sessionCookie } from "@/server/session-token";
import { createZoteroClient } from "@/server/zotero/client";
import type { ZoteroCollection, ZoteroFetchFn, ZoteroItem } from "@/server/zotero/types";
import {
  buildSafeZoteroDate,
  buildZoteroCreatePayload,
  buildZoteroPatchPayload,
  getZoteroVenueField,
  normalizeDoi,
} from "@/server/zotero/venue-map";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let trpcMod: typeof import("@/server/api/trpc");
let referenceMergeMod: typeof import("@/server/api/routers/reference-merge");
let zoteroRouterMod: typeof import("@/server/api/routers/zotero");
let cryptoMod: typeof import("@/server/crypto");

const encryptString = (value: string, aad: string): string => cryptoMod.encryptString(value, aad);
const decryptString = (value: string | null, aad: string) => cryptoMod.decryptString(value, aad);
const encryptJson = (value: unknown, aad: string) => cryptoMod.encryptJson(value, aad);
const decryptJson = <T,>(value: string | null, aad: string) => cryptoMod.decryptJson<T>(value, aad);

const BASE_URL = "https://zotero.mock.test";

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function makeZoteroItem(
  key: string,
  version: number,
  overrides: Partial<ZoteroItem["data"]> = {},
): ZoteroItem {
  return {
    key,
    version,
    links: {
      alternate: {
        href: `https://www.zotero.org/researcher/items/${key}`,
        type: "text/html",
      },
    },
    data: {
      key,
      version,
      itemType: "journalArticle",
      title: `Study ${key}`,
      creators: [{ creatorType: "author", firstName: "Elena", lastName: "Vance" }],
      date: "2024-03-15",
      publicationTitle: "Journal of Hydrology",
      volume: "12",
      issue: "3",
      pages: "101-120",
      DOI: `10.1000/${key.toLowerCase()}`,
      url: `https://example.test/${key}`,
      abstractNote: `Abstract for ${key}`,
      tags: [{ tag: "rainfall" }, { tag: "ml" }],
      collections: ["COL00001"],
      ...overrides,
    },
  };
}

function makeCollection(key: string, name: string, parentCollection: string | false = false): ZoteroCollection {
  return {
    key,
    version: 1,
    data: { key, name, parentCollection, version: 1 },
    meta: { numCollections: 0, numItems: 2 },
  };
}

async function seedOwnerAndAuth() {
  const { db } = database;
  const [owner] = await db
    .insert(users)
    .values({
      email: "owner@example.test",
      name: "Test Owner",
      passwordHash: "fixture-hash",
      sessionVersion: 1,
    })
    .returning();

  const sessionPayload = createSessionToken({ userId: owner.id, email: owner.email, sv: owner.sessionVersion });
  const cookieHeader = (await sessionCookie(sessionPayload)).split(";", 1)[0]!;
  const webHeaders = new Headers({ cookie: cookieHeader });

  const rawToken = `rsk_${randomBytes(20).toString("hex")}`;
  await db.insert(apiTokens).values({
    userId: owner.id,
    label: "work-laptop",
    tokenPrefix: rawToken.slice(0, 10),
    tokenHash: createHash("sha256").update(rawToken).digest("hex"),
  });
  const bearerHeaders = new Headers({ authorization: `Bearer ${rawToken}` });

  return { owner, webHeaders, bearerHeaders };
}

async function createCaller(
  headers: Headers,
  fetchFn: ZoteroFetchFn,
  options?: { syncBudgetMs?: number; syncPageSize?: number; now?: () => number },
) {
  const client = createZoteroClient({ baseUrl: BASE_URL, fetchFn, requestTimeoutMs: 5_000 });
  const testRouter = trpcMod.createTRPCRouter({
    zotero: zoteroRouterMod.createZoteroRouter({
      client,
      syncBudgetMs: options?.syncBudgetMs,
      syncPageSize: options?.syncPageSize,
      now: options?.now,
    }),
    reference: referenceMergeMod.referenceMergeRouter,
  });
  const ctx = await trpcMod.createTRPCContext({ headers });
  return testRouter.createCaller(ctx);
}

async function seedResearchAndPaper(slug = "rainfall-study", paperTitle = "Draft Paper") {
  const { db } = database;
  const [research] = await db
    .insert(researches)
    .values({
      slug,
      title: "Rainfall Forecasting",
      abstract: encryptString("Encrypted study abstract", "researches.abstract"),
    })
    .returning();
  const [paper] = await db
    .insert(papers)
    .values({
      researchId: research.id,
      title: paperTitle,
    })
    .returning();
  return { research, paper };
}

beforeAll(async () => {
  database = await openTestDatabase();
  trpcMod = await import("@/server/api/trpc");
  referenceMergeMod = await import("@/server/api/routers/reference-merge");
  zoteroRouterMod = await import("@/server/api/routers/zotero");
  cryptoMod = await import("@/server/crypto");
});

beforeEach(async () => {
  const { db } = database;
  await db.delete(paperReferences);
  await db.delete(references);
  await db.delete(papers);
  await db.delete(researches);
  await db.delete(zoteroSyncState);
  await db.delete(zoteroConnections);
  await db.delete(apiTokens);
  await db.delete(accessLogs);
  await db.delete(appSettings);
  await db.delete(users);
});

describe("venue mapping, DOI normalization and safe date patch", () => {
  it("maps Zotero venue fields by itemType, normalizes DOIs, and preserves specific remote dates", () => {
    expect(getZoteroVenueField("journalArticle")).toBe("publicationTitle");
    expect(getZoteroVenueField("conferencePaper")).toBe("proceedingsTitle");
    expect(getZoteroVenueField("bookSection")).toBe("bookTitle");
    expect(getZoteroVenueField("book")).toBe("publisher");
    expect(getZoteroVenueField("thesis")).toBe("university");
    expect(getZoteroVenueField("preprint")).toBe("repository");
    expect(getZoteroVenueField("webpage")).toBe("websiteTitle");

    expect(normalizeDoi(" https://doi.org/10.1145/3581783.3612001 ")).toBe("10.1145/3581783.3612001");
    expect(normalizeDoi("DOI: 10.1000/ABC.99")).toBe("10.1000/abc.99");
    expect(normalizeDoi("   ")).toBeNull();

    // Safe date patch: preserves exact date when year unchanged, updates on year change, omits on unknown null.
    expect(buildSafeZoteroDate("2024-03-15", 2024)).toBe("2024-03-15");
    expect(buildSafeZoteroDate("March 2024", 2024)).toBe("March 2024");
    expect(buildSafeZoteroDate("2024-03-15", 2025)).toBe("2025");
    expect(buildSafeZoteroDate("in press", null)).toBe("in press");
    expect(buildSafeZoteroDate(undefined, null)).toBeUndefined();

    const confPayload = buildZoteroCreatePayload({
      itemType: "conferencePaper",
      title: "Transformer Rainfall",
      authors: [{ firstName: "Elena", lastName: "Vance" }],
      year: 2024,
      venue: "NeurIPS 2024",
      volume: "37",
      issue: "ignored-for-conf",
      pages: "1-12",
      doi: "https://doi.org/10.5555/NEURIPS.2024",
      url: "https://example.test/paper",
      abstract: "Abstract text",
      tags: ["ml"],
      zoteroCollectionKeys: ["COL00001"],
    });
    expect(confPayload.proceedingsTitle).toBe("NeurIPS 2024");
    expect(confPayload).not.toHaveProperty("publicationTitle");
    expect(confPayload).not.toHaveProperty("issue");
    expect(confPayload.DOI).toBe("10.5555/neurips.2024");

    const safePatch = buildZoteroPatchPayload(
      {
        itemType: "journalArticle",
        title: "Updated Title",
        authors: [{ firstName: "Elena", lastName: "Vance" }],
        year: 2024,
        venue: "Nature Water",
        volume: "2",
        issue: "1",
        pages: "10-20",
        doi: "10.1000/water",
        url: null,
        abstract: null,
        tags: [],
        zoteroCollectionKeys: ["COL00001"],
      },
      {
        existingRemoteData: {
          key: "ABCD1234",
          version: 5,
          itemType: "journalArticle",
          date: "2024-03-15",
        },
      },
    );
    expect(safePatch.date).toBe("2024-03-15");
    expect(safePatch.publicationTitle).toBe("Nature Water");
  });
});

describe("Zotero connection, encryption AAD, same-account binding and webOnlyProcedure", () => {
  it("encrypts zoteroConnections.apiKey with exact AAD, enforces scopes, same-account binding, and disconnect retention", async () => {
    const { webHeaders, bearerHeaders } = await seedOwnerAndAuth();
    const secretKeyA1 = "ZOTERO_SECRET_KEY_USER_A_1111";
    const secretKeyA2 = "ZOTERO_SECRET_KEY_USER_A_2222";
    const secretKeyB = "ZOTERO_SECRET_KEY_USER_B_9999";
    const readOnlyKey = "ZOTERO_SECRET_KEY_READONLY_00";

    const mockFetch: ZoteroFetchFn = async (input, init) => {
      const url = String(input);
      const apiKey = new Headers(init?.headers).get("Zotero-API-Key");
      if (url.endsWith("/keys/current")) {
        if (apiKey === readOnlyKey) {
          return jsonResponse({ userID: 1001, username: "alice", access: { user: { library: true, write: false } } });
        }
        if (apiKey === secretKeyA1 || apiKey === secretKeyA2) {
          return jsonResponse({ userID: 1001, username: "alice", access: { user: { library: true, write: true } } });
        }
        if (apiKey === secretKeyB) {
          return jsonResponse({ userID: 2002, username: "bob", access: { user: { library: true, write: true } } });
        }
        return jsonResponse({ message: "Forbidden" }, 403);
      }
      return jsonResponse({}, 404);
    };

    const webCaller = await createCaller(webHeaders, mockFetch);
    const bearerCaller = await createCaller(bearerHeaders, mockFetch);

    // Bearer token is FORBIDDEN on all web-only credential & trash mutations.
    await expect(bearerCaller.zotero.connect({ apiKey: secretKeyA1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(bearerCaller.zotero.testConnection()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(bearerCaller.zotero.replaceKey({ apiKey: secretKeyA2 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(bearerCaller.zotero.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      bearerCaller.zotero.trashRemoteItem({ referenceId: "ref-1", confirmZoteroKey: "ABCD1234" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Read-only key rejected due to missing write scope.
    await expect(webCaller.zotero.connect({ apiKey: readOnlyKey })).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Valid connect stores encrypted apiKey with exact AAD zoteroConnections.apiKey.
    const connected = await webCaller.zotero.connect({ apiKey: secretKeyA1 });
    expect(connected).toMatchObject({
      connected: true,
      zoteroUserId: "1001",
      zoteroUsername: "alice",
      keyLast4: "1111",
      boundZoteroUserId: "1001",
    });

    const rawRows = await database.db.all<{ api_key: string }>(sql`SELECT api_key FROM zotero_connections`);
    expect(rawRows).toHaveLength(1);
    expect(rawRows[0]!.api_key).toMatch(/^v1:/);
    expect(rawRows[0]!.api_key).not.toContain(secretKeyA1);
    expect(decryptString(rawRows[0]!.api_key, "zoteroConnections.apiKey")).toBe(secretKeyA1);
    expect(() => decryptString(rawRows[0]!.api_key, "references.abstract")).toThrow();

    // Bearer can read status (never returns plaintext apiKey).
    const status = await bearerCaller.zotero.status();
    expect(status).toMatchObject({
      connected: true,
      zoteroUserId: "1001",
      zoteroUsername: "alice",
      keyLast4: "1111",
      boundZoteroUserId: "1001",
      hasLinkedRecords: false,
    });
    expect(JSON.stringify(status)).not.toContain(secretKeyA1);

    // testConnection updates lastVerifiedAt.
    const tested = await webCaller.zotero.testConnection();
    expect(tested).toMatchObject({ ok: true, hasLibrary: true, hasWrite: true, zoteroUserId: "1001" });

    // replaceKey rejects different Zotero account, accepts same account.
    await expect(webCaller.zotero.replaceKey({ apiKey: secretKeyB })).rejects.toMatchObject({ code: "CONFLICT" });
    const replaced = await webCaller.zotero.replaceKey({ apiKey: secretKeyA2 });
    expect(replaced.keyLast4).toBe("2222");

    // Seed a Zotero-linked reference + sync cursor.
    const [linkedRef] = await database.db
      .insert(references)
      .values({
        zoteroKey: "LINK0001",
        title: "Linked Study",
      })
      .returning();
    const [ownerRow] = await database.db.select().from(users);
    await database.db.insert(zoteroSyncState).values({
      userId: ownerRow!.id,
      scopeKey: "COL00001",
      lastLibraryVersion: 42,
      lastSyncedAt: new Date(),
    });

    // disconnect clears connection & sync cursors, RETAINS boundZoteroUserId while linked records exist.
    const disconnectedWithRecords = await webCaller.zotero.disconnect();
    expect(disconnectedWithRecords).toEqual({ ok: true, boundZoteroUserIdRetained: true });
    expect(await database.db.select().from(zoteroConnections)).toEqual([]);
    expect(await database.db.select().from(zoteroSyncState)).toEqual([]);

    const statusAfterDisconnect = await webCaller.zotero.status();
    expect(statusAfterDisconnect).toMatchObject({
      connected: false,
      boundZoteroUserId: "1001",
      hasLinkedRecords: true,
    });

    // Reconnecting with a different Zotero account is rejected while linked records exist.
    await expect(webCaller.zotero.connect({ apiKey: secretKeyB })).rejects.toMatchObject({ code: "CONFLICT" });

    // Reconnecting with the SAME account succeeds.
    await expect(webCaller.zotero.connect({ apiKey: secretKeyA1 })).resolves.toMatchObject({
      connected: true,
      zoteroUserId: "1001",
    });

    // Removing the last Zotero-linked record allows disconnect to clear boundZoteroUserId.
    await database.db.delete(references).where(eq(references.id, linkedRef!.id));
    const disconnectedClean = await webCaller.zotero.disconnect();
    expect(disconnectedClean).toEqual({ ok: true, boundZoteroUserIdRetained: false });

    const finalStatus = await webCaller.zotero.status();
    expect(finalStatus.boundZoteroUserId).toBeNull();
    await expect(webCaller.zotero.connect({ apiKey: secretKeyB })).resolves.toMatchObject({
      connected: true,
      zoteroUserId: "2002",
    });
  });
});

describe("Zotero sync engine: 304 cached auto-link, DOI dedup, local-edit guard, 429 vs timeout resume, trash & subcollection cap", () => {
  it("dedups local-only DOI, encrypts abstracts with AAD, links cached members on 304, protects local edits, and handles trash/un-trash", async () => {
    const { webHeaders } = await seedOwnerAndAuth();
    const { research, paper: paper1 } = await seedResearchAndPaper("hydro-ml", "Paper 1");
    const [paper2] = await database.db
      .insert(papers)
      .values({ researchId: research.id, title: "Paper 2" })
      .returning();

    // Seed a local-only reference with an unnormalized DOI matching ITEM0001.
    const [manualRef] = await database.db
      .insert(references)
      .values({
        zoteroKey: null,
        title: "Manual Draft Title",
        doi: "https://doi.org/10.1000/ITEM0001",
      })
      .returning();

    const apiKey = "ZOTERO_SYNC_KEY_123456";
    let collectionStatus: 200 | 304 = 200;
    let remoteVersion = 10;
    let item1Title = "Remote Title v10";
    let item2Trashed = false;
    let activeItems: ZoteroItem[] = [
      makeZoteroItem("ITEM0001", 10, {
        title: item1Title,
        abstractNote: "Secret abstract one",
        DOI: "10.1000/item0001",
      }),
      makeZoteroItem("ITEM0002", 10, {
        title: "Second Paper",
        abstractNote: "Secret abstract two",
      }),
    ];
    let sawIfModifiedSinceOnForce = false;
    let versionsUrlSawSince = false;

    const mockFetch: ZoteroFetchFn = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      if (url.pathname === "/keys/current") {
        return jsonResponse({ userID: 5001, username: "syncuser", access: { user: { library: true, write: true } } });
      }
      if (url.pathname === "/users/5001/collections/COL00001/items/top") {
        if (url.searchParams.get("format") === "versions") {
          if (url.searchParams.has("since")) versionsUrlSawSince = true;
          const versionMap: Record<string, number> = {};
          for (const item of activeItems) {
            if (!(item.key === "ITEM0002" && item2Trashed)) {
              versionMap[item.key] = item.version;
            }
          }
          return jsonResponse(versionMap, 200, { "Last-Modified-Version": String(remoteVersion) });
        }
        if (collectionStatus === 304 && headers.get("If-Modified-Since-Version")) {
          return new Response(null, { status: 304, headers: { "Last-Modified-Version": String(remoteVersion) } });
        }
        if (remoteVersion === 12 && headers.has("If-Modified-Since-Version")) {
          sawIfModifiedSinceOnForce = true;
        }
        const itemsToReturn = activeItems.filter((item) => !(item.key === "ITEM0002" && item2Trashed));
        return jsonResponse(itemsToReturn, 200, {
          "Last-Modified-Version": String(remoteVersion),
          "Total-Results": String(itemsToReturn.length),
        });
      }
      if (url.pathname === "/users/5001/items/trash") {
        const trashed = item2Trashed ? [makeZoteroItem("ITEM0002", remoteVersion, { deleted: 1 })] : [];
        return jsonResponse(trashed, 200, {
          "Last-Modified-Version": String(remoteVersion),
          "Total-Results": String(trashed.length),
        });
      }
      if (url.pathname === "/users/5001/deleted") {
        return jsonResponse({ items: [] }, 200, { "Last-Modified-Version": String(remoteVersion) });
      }
      return jsonResponse({}, 404);
    };

    const caller = await createCaller(webHeaders, mockFetch);
    await caller.zotero.connect({ apiKey });

    // 1. Initial sync adopts manualRef by normalized DOI and inserts ITEM0002.
    const firstSync = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper1.id,
      autoLink: true,
    });
    expect(firstSync).toMatchObject({
      status: "completed",
      added: 1,
      updated: 1,
      linked: 2,
      collectionVersion: 10,
    });
    expect(versionsUrlSawSince).toBe(false);

    // Raw SQL check: references.abstract & paperReferences.relevanceNotes are encrypted with exact AAD.
    const rawRefs = await database.db.all<{ id: string; zotero_key: string; abstract: string }>(
      sql`SELECT id, zotero_key, abstract FROM "references" ORDER BY zotero_key`,
    );
    expect(rawRefs).toHaveLength(2);
    expect(rawRefs[0]!.id).toBe(manualRef!.id);
    expect(rawRefs[0]!.zotero_key).toBe("ITEM0001");
    expect(rawRefs[0]!.abstract).toMatch(/^v1:/);
    expect(rawRefs[0]!.abstract).not.toContain("Secret abstract one");
    expect(decryptString(rawRefs[0]!.abstract, "references.abstract")).toBe("Secret abstract one");
    expect(() => decryptString(rawRefs[0]!.abstract, "papers.abstract")).toThrow();

    const rawPaperRefs = await database.db.all<{ relevance_notes: string }>(
      sql`SELECT relevance_notes FROM paper_references WHERE paper_id = ${paper1.id}`,
    );
    expect(rawPaperRefs).toHaveLength(2);
    for (const row of rawPaperRefs) {
      expect(row.relevance_notes).toMatch(/^v1:/);
      expect(decryptString(row.relevance_notes, "paperReferences.relevanceNotes")).toBe("");
    }

    // 2. 304 Not Modified still auto-links already-cached collection members to a brand-new paper.
    collectionStatus = 304;
    const cachedLinkSync = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper2!.id,
      autoLink: true,
    });
    expect(cachedLinkSync).toMatchObject({
      status: "completed",
      added: 0,
      updated: 0,
      linked: 2,
    });
    const paper2Links = await database.db
      .select()
      .from(paperReferences)
      .where(eq(paperReferences.paperId, paper2!.id));
    expect(paper2Links).toHaveLength(2);

    // 3. Local-edit protection skips overwriting locally modified fields unless forceOverwrite is true.
    await database.db
      .update(references)
      .set({ title: "Locally Edited Title", locallyModifiedAt: new Date() })
      .where(eq(references.id, manualRef!.id));

    collectionStatus = 200;
    remoteVersion = 11;
    item1Title = "Remote Title v11";
    activeItems = [
      makeZoteroItem("ITEM0001", 11, { title: item1Title, abstractNote: "Updated remote abstract" }),
      makeZoteroItem("ITEM0002", 11, { title: "Second Paper" }),
    ];

    const protectedSync = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      forceOverwrite: false,
    });
    expect(protectedSync.skippedLocallyModified).toContain(manualRef!.id);
    const [afterProtected] = await database.db
      .select()
      .from(references)
      .where(eq(references.id, manualRef!.id));
    expect(afterProtected!.title).toBe("Locally Edited Title");
    expect(afterProtected!.locallyModifiedAt).not.toBeNull();

    // 4. Explicit force + forceOverwrite ignores If-Modified-Since-Version, overwrites local edits, clears locallyModifiedAt.
    remoteVersion = 12;
    item1Title = "Remote Title v12";
    activeItems = [
      makeZoteroItem("ITEM0001", 12, { title: item1Title, abstractNote: "Force overwritten abstract" }),
      makeZoteroItem("ITEM0002", 12, { title: "Second Paper" }),
    ];
    const forcedSync = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      force: true,
      forceOverwrite: true,
    });
    expect(sawIfModifiedSinceOnForce).toBe(false);
    expect(forcedSync.skippedLocallyModified).toEqual([]);
    const [afterForced] = await database.db
      .select()
      .from(references)
      .where(eq(references.id, manualRef!.id));
    expect(afterForced!.title).toBe("Remote Title v12");
    expect(afterForced!.locallyModifiedAt).toBeNull();

    // 5. Trash marks zoteroDeleted=true WITHOUT unlinking paperReferences; un-trash resets zoteroDeleted=false.
    remoteVersion = 13;
    item2Trashed = true;
    const trashSync = await caller.zotero.syncCollection({ collectionKey: "COL00001" });
    expect(trashSync.markedDeleted).toBe(1);
    const [trashedRow] = await database.db
      .select()
      .from(references)
      .where(eq(references.zoteroKey, "ITEM0002"));
    expect(trashedRow!.zoteroDeleted).toBe(true);
    // Paper links are preserved even when trashed/removed from collection.
    const linksAfterTrash = await database.db
      .select()
      .from(paperReferences)
      .where(eq(paperReferences.paperId, paper1.id));
    expect(linksAfterTrash).toHaveLength(2);

    // Restore (un-trash) ITEM0002 in Zotero -> sync resets zoteroDeleted=false.
    remoteVersion = 14;
    item2Trashed = false;
    activeItems = [
      makeZoteroItem("ITEM0001", 12, { title: item1Title }),
      makeZoteroItem("ITEM0002", 14, { title: "Second Paper Restored" }),
    ];
    await caller.zotero.syncCollection({ collectionKey: "COL00001" });
    const [restoredRow] = await database.db
      .select()
      .from(references)
      .where(eq(references.zoteroKey, "ITEM0002"));
    expect(restoredRow!.zoteroDeleted).toBe(false);
  });

  it("separates HTTP 429 rate_limited from timeout/partial and resumes idempotently without duplicates or inflated counts", async () => {
    const { webHeaders } = await seedOwnerAndAuth();
    const { paper } = await seedResearchAndPaper("resume-study", "Resume Paper");

    const allFour = [
      makeZoteroItem("PAGE0001", 20),
      makeZoteroItem("PAGE0002", 20),
      makeZoteroItem("PAGE0003", 20),
      makeZoteroItem("PAGE0004", 20),
    ];

    let secondPageMode: "rate_limit" | "timeout" | "ok" = "rate_limit";

    const mockFetch: ZoteroFetchFn = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/keys/current") {
        return jsonResponse({ userID: 6001, username: "resumeuser", access: { user: { library: true, write: true } } });
      }
      if (url.pathname === "/users/6001/collections/COL00001/items/top") {
        if (url.searchParams.get("format") === "versions") {
          return jsonResponse(
            { PAGE0001: 20, PAGE0002: 20, PAGE0003: 20, PAGE0004: 20 },
            200,
            { "Last-Modified-Version": "20" },
          );
        }
        const start = Number(url.searchParams.get("start") ?? "0");
        const limit = Number(url.searchParams.get("limit") ?? "2");
        if (start >= 2) {
          if (secondPageMode === "rate_limit") {
            return jsonResponse({ message: "Too Many Requests" }, 429, { "Retry-After": "17" });
          }
          if (secondPageMode === "timeout") {
            const abortError = new Error("The operation was aborted");
            abortError.name = "AbortError";
            throw abortError;
          }
        }
        return jsonResponse(allFour.slice(start, start + limit), 200, {
          "Last-Modified-Version": "20",
          "Total-Results": "4",
        });
      }
      if (url.pathname === "/users/6001/items/trash") {
        return jsonResponse([], 200, { "Last-Modified-Version": "20", "Total-Results": "0" });
      }
      if (url.pathname === "/users/6001/deleted") {
        return jsonResponse({ items: [] }, 200, { "Last-Modified-Version": "20" });
      }
      return jsonResponse({}, 404);
    };

    const caller = await createCaller(webHeaders, mockFetch, { syncPageSize: 2 });
    await caller.zotero.connect({ apiKey: "ZOTERO_RESUME_KEY_1234" });

    // Run 1 hits HTTP 429 on page 2 -> returns rate_limited + retryAfterSeconds + checkpoint; cursor NOT committed.
    const rateLimitedRun = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper.id,
      autoLink: true,
    });
    expect(rateLimitedRun).toMatchObject({
      status: "rate_limited",
      retryAfterSeconds: 17,
      added: 2,
      linked: 2,
      checkpoint: { nextScopeIndex: 0, nextStart: 2, processed: 2 },
    });
    expect(await database.db.select().from(zoteroSyncState)).toEqual([]);

    // Run 2 hits AbortError on page 2 -> returns timeout (distinct from 429) with checkpoint; cursor still uncommitted.
    secondPageMode = "timeout";
    const timeoutRun = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper.id,
      autoLink: true,
      checkpoint: rateLimitedRun.checkpoint!,
    });
    expect(timeoutRun).toMatchObject({
      status: "timeout",
      retryAfterSeconds: null,
      added: 0,
      updated: 0,
      linked: 0,
      checkpoint: { nextScopeIndex: 0, nextStart: 2, processed: 2 },
    });
    expect(await database.db.select().from(zoteroSyncState)).toEqual([]);

    // Run 3 replays from start=0 to prove idempotency: already-synced page 1 produces 0 added/updated/linked!
    secondPageMode = "ok";
    const resumedRun = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper.id,
      autoLink: true,
      checkpoint: { nextScopeIndex: 0, nextStart: 0, processed: 0 },
    });
    expect(resumedRun).toMatchObject({
      status: "completed",
      added: 2,
      updated: 0,
      linked: 2,
      checkpoint: null,
      collectionVersion: 20,
    });

    // Exactly 4 references, 4 paper_references links, and cursor committed ONLY after full scope success.
    expect(await database.db.select().from(references)).toHaveLength(4);
    expect(await database.db.select().from(paperReferences)).toHaveLength(4);
    const cursors = await database.db.select().from(zoteroSyncState);
    expect(cursors).toEqual([
      expect.objectContaining({ scopeKey: "COL00001", lastLibraryVersion: 20 }),
    ]);
  });

  it("enforces web subcollection cap = 5 and allows deeper trees for API token recursive sync", async () => {
    const { webHeaders, bearerHeaders } = await seedOwnerAndAuth();
    const collections = [
      makeCollection("ROOT0001", "Root"),
      makeCollection("SUB00001", "Sub 1", "ROOT0001"),
      makeCollection("SUB00002", "Sub 2", "ROOT0001"),
      makeCollection("SUB00003", "Sub 3", "ROOT0001"),
      makeCollection("SUB00004", "Sub 4", "ROOT0001"),
      makeCollection("SUB00005", "Sub 5", "ROOT0001"),
      makeCollection("SUB00006", "Sub 6", "SUB00005"),
    ];

    let includeSixth = true;

    const mockFetch: ZoteroFetchFn = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/keys/current") {
        return jsonResponse({ userID: 7001, username: "capuser", access: { user: { library: true, write: true } } });
      }
      if (url.pathname === "/users/7001/collections") {
        const list = includeSixth ? collections : collections.slice(0, 6);
        return jsonResponse(list, 200, { "Total-Results": String(list.length) });
      }
      if (url.pathname.endsWith("/items/top")) {
        if (url.searchParams.get("format") === "versions") {
          return jsonResponse({}, 200, { "Last-Modified-Version": "5" });
        }
        return jsonResponse([], 200, { "Last-Modified-Version": "5", "Total-Results": "0" });
      }
      if (url.pathname === "/users/7001/items/trash") {
        return jsonResponse([], 200, { "Last-Modified-Version": "5", "Total-Results": "0" });
      }
      return jsonResponse({ items: [] }, 200, { "Last-Modified-Version": "5" });
    };

    const webCaller = await createCaller(webHeaders, mockFetch);
    const bearerCaller = await createCaller(bearerHeaders, mockFetch);
    await webCaller.zotero.connect({ apiKey: "ZOTERO_CAP_KEY_123456" });

    // 6 subcollections exceeds web cap = 5 (even if web passes recursive: true).
    await expect(
      webCaller.zotero.syncCollection({
        collectionKey: "ROOT0001",
        includeSubcollections: true,
        recursive: true,
      }),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("risetkit ref sync-zotero --recursive"),
    });

    // CLI / API token with recursive: true succeeds across all 7 scopes (root + 6 subcollections).
    const cliResult = await bearerCaller.zotero.syncCollection({
      collectionKey: "ROOT0001",
      includeSubcollections: true,
      recursive: true,
    });
    expect(cliResult.status).toBe("completed");
    expect(cliResult.scopesSynced).toHaveLength(7);

    // Audit log recorded for API token mutation.
    const auditRows = await database.db
      .select()
      .from(accessLogs)
      .where(eq(accessLogs.action, "agent_mutation"));
    expect(auditRows.length).toBeGreaterThanOrEqual(1);

    // 5 subcollections succeeds on web session.
    includeSixth = false;
    const webResult = await webCaller.zotero.syncCollection({
      collectionKey: "ROOT0001",
      includeSubcollections: true,
    });
    expect(webResult.status).toBe("completed");
    expect(webResult.scopesSynced).toHaveLength(6);
  });

  it("returns partial checkpoint on wall-clock budget expiry and supports listCollections, searchRemote, and importRemoteItem", async () => {
    const { webHeaders } = await seedOwnerAndAuth();
    const { paper } = await seedResearchAndPaper("budget-study", "Budget Paper");

    const [localDoiRef] = await database.db
      .insert(references)
      .values({ zoteroKey: null, title: "Local DOI Match", doi: "10.1000/srch0001" })
      .returning();

    let clockMs = 1_000_000;
    const items = [makeZoteroItem("BUDG0001", 30), makeZoteroItem("BUDG0002", 30)];

    const mockFetch: ZoteroFetchFn = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === "/keys/current") {
        return jsonResponse({ userID: 7501, username: "budgetuser", access: { user: { library: true, write: true } } });
      }
      if (url.pathname === "/users/7501/collections") {
        return jsonResponse([makeCollection("COL00001", "Hydrology")], 200, { "Total-Results": "1" });
      }
      if (url.pathname === "/users/7501/collections/COL00001/items/top") {
        if (url.searchParams.get("format") === "versions") {
          return jsonResponse({ BUDG0001: 30, BUDG0002: 30 }, 200, { "Last-Modified-Version": "30" });
        }
        const start = Number(url.searchParams.get("start") ?? "0");
        // Simulate 600ms elapsed per page against a 500ms budget.
        clockMs += 600;
        return jsonResponse(items.slice(start, start + 1), 200, {
          "Last-Modified-Version": "30",
          "Total-Results": "2",
        });
      }
      if (url.pathname === "/users/7501/items/top") {
        return jsonResponse([
          makeZoteroItem("SRCH0001", 31, { title: "Search Match DOI", DOI: "https://doi.org/10.1000/SRCH0001" }),
          makeZoteroItem("SRCH0002", 31, { title: "Fresh Remote Item", DOI: "10.1000/srch0002" }),
        ]);
      }
      if (url.pathname === "/users/7501/items/SRCH0002") {
        return jsonResponse(makeZoteroItem("SRCH0002", 31, { title: "Fresh Remote Item", DOI: "10.1000/srch0002" }));
      }
      if (url.pathname === "/users/7501/items/trash") {
        return jsonResponse([], 200, { "Last-Modified-Version": "30", "Total-Results": "0" });
      }
      return jsonResponse({ items: [] }, 200, { "Last-Modified-Version": "30" });
    };

    const caller = await createCaller(webHeaders, mockFetch, {
      syncBudgetMs: 500,
      syncPageSize: 1,
      now: () => clockMs,
    });
    await caller.zotero.connect({ apiKey: "ZOTERO_BUDGET_KEY_1234" });

    const collections = await caller.zotero.listCollections();
    expect(collections.collections).toEqual([
      expect.objectContaining({ key: "COL00001", name: "Hydrology", parentCollection: null }),
    ]);

    // First call hits 500ms wall-clock budget after page 1 -> returns status: 'partial' + checkpoint.
    const partial = await caller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper.id,
      autoLink: true,
    });
    expect(partial).toMatchObject({
      status: "partial",
      added: 1,
      linked: 1,
      checkpoint: { nextScopeIndex: 0, nextStart: 1, processed: 1 },
    });

    // Resume with larger budget finishes cleanly without duplicating links.
    const resumedCaller = await createCaller(webHeaders, mockFetch, {
      syncBudgetMs: 10_000,
      syncPageSize: 1,
      now: () => clockMs,
    });
    const completed = await resumedCaller.zotero.syncCollection({
      collectionKey: "COL00001",
      paperId: paper.id,
      autoLink: true,
      checkpoint: partial.checkpoint!,
    });
    expect(completed).toMatchObject({ status: "completed", added: 1, linked: 1, checkpoint: null });

    // searchRemote annotates exact DOI match against localDoiRef.
    const search = await resumedCaller.zotero.searchRemote({ query: "Search" });
    expect(search.items).toEqual([
      expect.objectContaining({
        zoteroKey: "SRCH0001",
        existingReferenceId: localDoiRef!.id,
        matchType: "doi",
      }),
      expect.objectContaining({
        zoteroKey: "SRCH0002",
        existingReferenceId: null,
        matchType: null,
      }),
    ]);

    // importRemoteItem imports and links to paper.
    const imported = await resumedCaller.zotero.importRemoteItem({
      zoteroKey: "SRCH0002",
      paperId: paper.id,
      autoLink: true,
    });
    expect(imported).toMatchObject({ status: "added", linked: true });
  });
});

describe("Zotero push, HTTP 412 reconciliation, discardLocalEdits, and trashRemoteItem", () => {
  it("creates with Zotero-Write-Token, returns structured 412 remote compare preserving draft, reconciles retryPush, discards local edits, and trashes safely", async () => {
    const { webHeaders } = await seedOwnerAndAuth();

    let capturedWriteToken: string | null = null;
    const capturedCreateBodies: Record<string, unknown>[][] = [];
    let capturedPatchVersion: string | null = null;
    let capturedTrashPayload: Record<string, unknown> | null = null;
    let sawPermanentDelete = false;
    let remoteVersion = 7;
    let remoteTitle = "Remote Concurrent Edit";

    const mockFetch: ZoteroFetchFn = async (input, init) => {
      const url = new URL(String(input));
      const method = (init?.method ?? "GET").toUpperCase();
      const headers = new Headers(init?.headers);

      if (method === "DELETE") {
        sawPermanentDelete = true;
        return jsonResponse({}, 500);
      }
      if (url.pathname === "/keys/current") {
        return jsonResponse({ userID: 8001, username: "pushuser", access: { user: { library: true, write: true } } });
      }
      if (url.pathname === "/users/8001/items" && method === "POST") {
        capturedWriteToken = headers.get("Zotero-Write-Token");
        const parsedBody = JSON.parse(String(init?.body)) as Record<string, unknown>[];
        capturedCreateBodies.push(parsedBody);
        return jsonResponse({
          successful: {
            "0": makeZoteroItem("NEWK0001", 3, {
              itemType: "conferencePaper",
              title: String(parsedBody[0]?.title ?? ""),
              proceedingsTitle: String(parsedBody[0]?.proceedingsTitle ?? ""),
              collections: ["COL00001"],
            }),
          },
        });
      }
      if (url.pathname === "/users/8001/items/NEWK0001" && method === "PATCH") {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        capturedPatchVersion = headers.get("If-Unmodified-Since-Version");
        if (body.deleted === 1) {
          capturedTrashPayload = body;
          remoteVersion += 1;
          return new Response(null, { status: 204, headers: { "Last-Modified-Version": String(remoteVersion) } });
        }
        if (Number(capturedPatchVersion) !== remoteVersion) {
          return new Response(null, { status: 412 });
        }
        remoteVersion += 1;
        remoteTitle = String(body.title ?? remoteTitle);
        return new Response(null, { status: 204, headers: { "Last-Modified-Version": String(remoteVersion) } });
      }
      if (url.pathname === "/users/8001/items/NEWK0001" && method === "GET") {
        return jsonResponse(
          makeZoteroItem("NEWK0001", remoteVersion, {
            itemType: "conferencePaper",
            title: remoteTitle,
            proceedingsTitle: "ICML 2024",
            date: "2024-07-21",
            abstractNote: "Remote canonical abstract",
          }),
        );
      }
      return jsonResponse({}, 404);
    };

    const caller = await createCaller(webHeaders, mockFetch);
    await caller.zotero.connect({ apiKey: "ZOTERO_PUSH_KEY_123456" });

    // Create a local manual conference paper reference with encrypted localPdfPath.
    const [ref] = await database.db
      .insert(references)
      .values({
        itemType: "conferencePaper",
        title: "Local Conference Paper",
        authors: [{ firstName: "Elena", lastName: "Vance" }],
        year: 2024,
        venue: "ICML 2024",
        doi: "10.1000/icml.2024",
        abstract: encryptString("Local abstract", "references.abstract"),
        localPdfPath: encryptString("~/papers/icml2024.pdf", "references.localPdfPath"),
        locallyModifiedAt: new Date(),
        zoteroCollectionKeys: ["COL00001"],
      })
      .returning();

    // 1. POST create sends Zotero-Write-Token and mapped proceedingsTitle.
    const created = await caller.zotero.pushReference({ referenceId: ref!.id });
    expect(created).toMatchObject({
      status: "ok",
      referenceId: ref!.id,
      zoteroKey: "NEWK0001",
      zoteroVersion: 3,
    });
    expect(capturedWriteToken).toMatch(/^[a-f0-9]{32}$/);
    expect(capturedCreateBodies[0]?.[0]?.proceedingsTitle).toBe("ICML 2024");

    // 2. Edit locally, then push while remote is at version 7 -> HTTP 412 Conflict!
    await database.db
      .update(references)
      .set({ title: "My Unpushed Local Draft", locallyModifiedAt: new Date() })
      .where(eq(references.id, ref!.id));

    const conflict = await caller.zotero.pushReference({ referenceId: ref!.id });
    expect(conflict.status).toBe("conflict_412");
    if (conflict.status === "conflict_412") {
      expect(conflict.remoteItem?.title).toBe("Remote Concurrent Edit");
      expect(conflict.remoteItem?.zoteroVersion).toBe(7);
      expect(conflict.localReference.title).toBe("My Unpushed Local Draft");
      expect(conflict.localReference.locallyModifiedAt).not.toBeNull();
    }
    // Verify local draft was preserved in DB.
    const [stillDraft] = await database.db.select().from(references).where(eq(references.id, ref!.id));
    expect(stillDraft!.title).toBe("My Unpushed Local Draft");
    expect(stillDraft!.locallyModifiedAt).not.toBeNull();

    // 3. Reconciled retryPush with expectedZoteroVersion = 7 succeeds and clears locallyModifiedAt.
    const retried = await caller.zotero.pushReference({
      referenceId: ref!.id,
      expectedZoteroVersion: 7,
      existingRemoteDate: "2024-07-21",
    });
    expect(retried).toMatchObject({ status: "ok", zoteroVersion: 8 });
    expect(capturedPatchVersion).toBe("7");

    const [afterRetry] = await database.db.select().from(references).where(eq(references.id, ref!.id));
    expect(afterRetry!.locallyModifiedAt).toBeNull();
    expect(afterRetry!.zoteroVersion).toBe(8);

    // 4. discardLocalEdits fetches remote item, overwrites local edits, clears locallyModifiedAt, preserves localPdfPath.
    await database.db
      .update(references)
      .set({ title: "Temporary Bad Edit", locallyModifiedAt: new Date() })
      .where(eq(references.id, ref!.id));
    remoteTitle = "Canonical Remote Title";
    remoteVersion = 9;

    const discarded = await caller.zotero.discardLocalEdits({ referenceId: ref!.id });
    expect(discarded).toMatchObject({ status: "ok", zoteroVersion: 9, title: "Canonical Remote Title" });

    const [afterDiscard] = await database.db.select().from(references).where(eq(references.id, ref!.id));
    expect(afterDiscard!.title).toBe("Canonical Remote Title");
    expect(afterDiscard!.locallyModifiedAt).toBeNull();
    expect(decryptString(afterDiscard!.localPdfPath, "references.localPdfPath")).toBe("~/papers/icml2024.pdf");

    // 5. trashRemoteItem requires exact 8-char confirmation key, sends PATCH { deleted: 1 } (never DELETE).
    await expect(
      caller.zotero.trashRemoteItem({ referenceId: ref!.id, confirmZoteroKey: "WRONGKEY" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    const trashed = await caller.zotero.trashRemoteItem({
      referenceId: ref!.id,
      confirmZoteroKey: "NEWK0001",
    });
    expect(trashed).toMatchObject({ status: "ok", zoteroDeleted: true, zoteroKey: "NEWK0001" });
    expect(capturedTrashPayload).toEqual({ deleted: 1 });
    expect(sawPermanentDelete).toBe(false);
  });
});

describe("mergeReferences: deterministic rules, Swap sole Zotero identity transfer, 2-tier guard, and stale preview CONFLICT", () => {
  it("transfers sole active Zotero identity when Keep is local-only, merges SOTA/links deterministically, and preserves encrypted localPdfPath AAD", async () => {
    const { webHeaders } = await seedOwnerAndAuth();
    const { research, paper: paperA } = await seedResearchAndPaper("merge-study", "Paper A");
    const [paperB] = await database.db
      .insert(papers)
      .values({ researchId: research.id, title: "Paper B" })
      .returning();

    const [localKeep] = await database.db
      .insert(references)
      .values({
        zoteroKey: null,
        title: "Local Keep Reference",
        tags: ["ml", "local"],
        zoteroCollectionKeys: [],
        localPdfPath: null,
        abstract: null,
      })
      .returning();

    const [zoteroDup] = await database.db
      .insert(references)
      .values({
        zoteroKey: "SOLE1234",
        zoteroUrl: "https://www.zotero.org/u/items/SOLE1234",
        zoteroVersion: 15,
        zoteroCollectionKeys: ["COL00001", "COL00002"],
        zoteroDeleted: false,
        title: "Zotero Duplicate Reference",
        year: 2024,
        doi: "10.1000/sole",
        tags: ["ml", "hydrology"],
        localPdfPath: encryptString("~/pdfs/sole.pdf", "references.localPdfPath"),
        abstract: encryptString("Sole Zotero abstract", "references.abstract"),
      })
      .returning();

    // Paper A links BOTH keep and duplicate -> deterministic combine!
    await database.db.insert(paperReferences).values([
      {
        paperId: paperA.id,
        referenceId: localKeep!.id,
        inSotaTable: false,
        sotaOrder: 0,
        readStatus: "reading",
        verificationStatus: "unverified",
        citedInSections: ["Section 1"],
        sotaFields: encryptJson({ method: "CNN", gap: "" }, "paperReferences.sotaFields"),
        relevanceNotes: encryptString("Keep note", "paperReferences.relevanceNotes"),
      },
      {
        paperId: paperA.id,
        referenceId: zoteroDup!.id,
        inSotaTable: true,
        sotaOrder: 3,
        readStatus: "read",
        verificationStatus: "verified",
        citedInSections: ["Section 1", "Section 2"],
        sotaFields: encryptJson({ method: "Ignored dup method", gap: "Limited basin" }, "paperReferences.sotaFields"),
        relevanceNotes: encryptString("Duplicate note", "paperReferences.relevanceNotes"),
      },
      // Paper B links ONLY duplicate -> moved to keep!
      {
        paperId: paperB!.id,
        referenceId: zoteroDup!.id,
        inSotaTable: true,
        sotaOrder: 1,
        readStatus: "unread",
        verificationStatus: "verified",
        citedInSections: ["Section 3"],
        sotaFields: encryptJson({ dataset: "ERA5" }, "paperReferences.sotaFields"),
        relevanceNotes: encryptString("Paper B note", "paperReferences.relevanceNotes"),
      },
    ]);

    const caller = await createCaller(webHeaders, async () => jsonResponse({}, 404));

    // Reject self-merge.
    await expect(
      caller.reference.previewMerge({ keepId: localKeep!.id, duplicateId: localKeep!.id }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Preview with Keep = local-only, Duplicate = sole active Zotero item.
    const preview = await caller.reference.previewMerge({
      keepId: localKeep!.id,
      duplicateId: zoteroDup!.id,
    });
    expect(preview.guardTier).toBe("direct");
    expect(preview.transfersZoteroIdentity).toBe(true);
    expect(preview.mergedSummary).toMatchObject({
      resultingZoteroKey: "SOLE1234",
      tags: ["ml", "local", "hydrology"],
      zoteroCollectionKeys: ["COL00001", "COL00002"],
      localPdfPreserved: true,
      papersMoved: 1,
      papersCombined: 1,
      totalLinkedPapersAfter: 2,
    });

    // Execute transactional merge.
    const result = await caller.reference.mergeReferences({
      keepId: localKeep!.id,
      duplicateId: zoteroDup!.id,
      expectedKeepUpdatedAt: preview.expectedKeepUpdatedAt,
      expectedDuplicateUpdatedAt: preview.expectedDuplicateUpdatedAt,
      expectedGuardTier: preview.expectedGuardTier,
    });
    expect(result).toMatchObject({
      keepId: localKeep!.id,
      deletedDuplicateId: zoteroDup!.id,
      guardTier: "direct",
      transferredZoteroIdentity: true,
      resultingZoteroKey: "SOLE1234",
      papersMoved: 1,
      papersCombined: 1,
    });

    // Duplicate deleted, Keep now holds transferred Zotero identity + encrypted localPdfPath/abstract with exact AAD!
    const remainingRefs = await database.db.select().from(references);
    expect(remainingRefs).toHaveLength(1);
    const mergedRef = remainingRefs[0]!;
    expect(mergedRef.id).toBe(localKeep!.id);
    expect(mergedRef.zoteroKey).toBe("SOLE1234");
    expect(mergedRef.zoteroUrl).toBe("https://www.zotero.org/u/items/SOLE1234");
    expect(mergedRef.zoteroVersion).toBe(15);
    expect(mergedRef.zoteroCollectionKeys).toEqual(["COL00001", "COL00002"]);
    expect(mergedRef.tags).toEqual(["ml", "local", "hydrology"]);

    const rawDisk = await database.db.all<{ local_pdf_path: string; abstract: string }>(
      sql`SELECT local_pdf_path, abstract FROM "references" WHERE id = ${localKeep!.id}`,
    );
    expect(rawDisk[0]!.local_pdf_path).toMatch(/^v1:/);
    expect(rawDisk[0]!.local_pdf_path).not.toContain("~/pdfs/sole.pdf");
    expect(decryptString(rawDisk[0]!.local_pdf_path, "references.localPdfPath")).toBe("~/pdfs/sole.pdf");
    expect(() => decryptString(rawDisk[0]!.local_pdf_path, "references.abstract")).toThrow();
    expect(decryptString(rawDisk[0]!.abstract, "references.abstract")).toBe("Sole Zotero abstract");

    // Verify deterministic paperReferences merge on Paper A and move on Paper B.
    const linksAfter = await database.db.select().from(paperReferences);
    expect(linksAfter).toHaveLength(2);
    const linkA = linksAfter.find((row) => row.paperId === paperA.id)!;
    expect(linkA.inSotaTable).toBe(true);
    expect(linkA.sotaOrder).toBe(3);
    expect(linkA.readStatus).toBe("read");
    expect(linkA.verificationStatus).toBe("verified");
    expect(linkA.citedInSections).toEqual(["Section 1", "Section 2"]);
    expect(decryptJson(linkA.sotaFields, "paperReferences.sotaFields")).toEqual({
      method: "CNN",
      gap: "Limited basin",
    });
    expect(decryptString(linkA.relevanceNotes, "paperReferences.relevanceNotes")).toBe(
      "Keep note\n\nDuplicate note",
    );

    const linkB = linksAfter.find((row) => row.paperId === paperB!.id)!;
    expect(linkB.referenceId).toBe(localKeep!.id);
  });

  it("enforces 2-tier Zotero guard and rejects stale preview with CONFLICT inside BEGIN IMMEDIATE", async () => {
    const { webHeaders } = await seedOwnerAndAuth();
    const [ref1] = await database.db
      .insert(references)
      .values({ zoteroKey: "ACTV0001", zoteroDeleted: false, title: "Active One" })
      .returning();
    const [ref2] = await database.db
      .insert(references)
      .values({ zoteroKey: "ACTV0002", zoteroDeleted: false, title: "Active Two" })
      .returning();

    const caller = await createCaller(webHeaders, async () => jsonResponse({}, 404));

    const preview = await caller.reference.previewMerge({
      keepId: ref1!.id,
      duplicateId: ref2!.id,
    });
    expect(preview.guardTier).toBe("confirm_both_active");
    expect(preview.transfersZoteroIdentity).toBe(false);

    // Without confirmation checkbox -> BAD_REQUEST.
    await expect(
      caller.reference.mergeReferences({
        keepId: ref1!.id,
        duplicateId: ref2!.id,
        expectedKeepUpdatedAt: preview.expectedKeepUpdatedAt,
        expectedDuplicateUpdatedAt: preview.expectedDuplicateUpdatedAt,
        expectedGuardTier: preview.expectedGuardTier,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Mutate ref2 concurrently -> stale preview must fail with CONFLICT!
    await database.db
      .update(references)
      .set({ title: "Changed Concurrently", updatedAt: new Date(ref2!.updatedAt.getTime() + 5_000) })
      .where(eq(references.id, ref2!.id));

    await expect(
      caller.reference.mergeReferences({
        keepId: ref1!.id,
        duplicateId: ref2!.id,
        expectedKeepUpdatedAt: preview.expectedKeepUpdatedAt,
        expectedDuplicateUpdatedAt: preview.expectedDuplicateUpdatedAt,
        expectedGuardTier: preview.expectedGuardTier,
        confirmActiveZoteroDuplicate: true,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Re-preview after concurrent update -> confirmActiveZoteroDuplicate succeeds!
    const refreshedPreview = await caller.reference.previewMerge({
      keepId: ref1!.id,
      duplicateId: ref2!.id,
    });
    const merged = await caller.reference.mergeReferences({
      keepId: ref1!.id,
      duplicateId: ref2!.id,
      expectedKeepUpdatedAt: refreshedPreview.expectedKeepUpdatedAt,
      expectedDuplicateUpdatedAt: refreshedPreview.expectedDuplicateUpdatedAt,
      expectedGuardTier: refreshedPreview.expectedGuardTier,
      confirmActiveZoteroDuplicate: true,
    });
    expect(merged).toMatchObject({
      keepId: ref1!.id,
      deletedDuplicateId: ref2!.id,
      guardTier: "confirm_both_active",
      resultingZoteroKey: "ACTV0001",
    });

    // When duplicate is trashed in Zotero (zoteroDeleted: true), tier is direct without checkbox.
    const [trashedDup] = await database.db
      .insert(references)
      .values({ zoteroKey: "TRSH0003", zoteroDeleted: true, title: "Trashed Dup" })
      .returning();
    const directPreview = await caller.reference.previewMerge({
      keepId: ref1!.id,
      duplicateId: trashedDup!.id,
    });
    expect(directPreview.guardTier).toBe("direct");
    await expect(
      caller.reference.mergeReferences({
        keepId: ref1!.id,
        duplicateId: trashedDup!.id,
        expectedKeepUpdatedAt: directPreview.expectedKeepUpdatedAt,
        expectedDuplicateUpdatedAt: directPreview.expectedDuplicateUpdatedAt,
        expectedGuardTier: directPreview.expectedGuardTier,
      }),
    ).resolves.toMatchObject({ guardTier: "direct", deletedDuplicateId: trashedDup!.id });
  });
});
