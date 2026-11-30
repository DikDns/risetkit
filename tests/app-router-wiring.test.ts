import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  appSettings,
  references,
  users,
  zoteroConnections,
} from "@/server/db/schema";
import { createZoteroClient } from "@/server/zotero/client";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let cryptoMod: typeof import("@/server/crypto");
let rootMod: typeof import("@/server/api/root");
let referenceMod: typeof import("@/server/api/routers/reference");
let routeMod: typeof import("@/app/api/trpc/[trpc]/route");
let sessionTokenMod: typeof import("@/server/session-token");

let ownerId = "";

beforeAll(async () => {
  database = await openTestDatabase();
  cryptoMod = await import("@/server/crypto");
  rootMod = await import("@/server/api/root");
  referenceMod = await import("@/server/api/routers/reference");
  routeMod = await import("@/app/api/trpc/[trpc]/route");
  sessionTokenMod = await import("@/server/session-token");
});

beforeEach(async () => {
  await database.db.delete(references);
  await database.db.delete(zoteroConnections);
  await database.db.delete(appSettings);
  await database.db.delete(users);

  ownerId = randomUUID();
  await database.db.insert(users).values({
    id: ownerId,
    email: "integrator@example.test",
    name: "Workspace Owner",
    passwordHash: "scrypt$unused",
    role: "owner",
    sessionVersion: 1,
  });
});

function createWebCtx() {
  return {
    db: database.db,
    headers: new Headers(),
    responseHeaders: new Headers(),
    auth: {
      type: "web_session" as const,
      userId: ownerId,
      email: "integrator@example.test",
      sv: 1,
      lastActivity: Date.now(),
      idleTimeoutMinutes: 30,
    },
    sessionToken: null,
  };
}

describe("V1 AppRouter wiring, reference.upsert Zotero hydration, and tRPC route headers", () => {
  it("exposes all V1 routers on appRouter including reference.previewMerge and reference.merge", async () => {
    const caller = rootMod.appRouter.createCaller(createWebCtx());

    const [keep] = await database.db
      .insert(references)
      .values({ title: "Keep Reference", tags: ["a"] })
      .returning();
    const [dup] = await database.db
      .insert(references)
      .values({ title: "Duplicate Reference", tags: ["b"] })
      .returning();

    const preview = await caller.reference.previewMerge({
      keepId: keep!.id,
      duplicateId: dup!.id,
    });
    expect(preview.guardTier).toBe("direct");

    const merged = await caller.reference.merge({
      keepId: keep!.id,
      duplicateId: dup!.id,
      expectedKeepUpdatedAt: preview.keep.updatedAt,
      expectedDuplicateUpdatedAt: preview.duplicate.updatedAt,
      expectedGuardTier: preview.guardTier,
    });
    expect(merged.keepId).toBe(keep!.id);
    expect(merged.deletedDuplicateId).toBe(dup!.id);

    // Smoke-check all 7 wired routers on appRouter
    expect(await caller.research.list({})).toHaveProperty("items");
    expect(await caller.security.getOverview()).toHaveProperty("activeTokenCount");
    expect(await caller.zotero.status()).toMatchObject({ connected: false });
    expect(typeof caller.auth.me).toBe("function");
    expect(typeof caller.advising.listNotes).toBe("function");
    expect(typeof caller.paper.list).toBe("function");
  });

  it("auto-hydrates reference.upsert from Zotero when only zoteroKey is passed and Zotero is connected", async () => {
    // 1. Without Zotero connection and without title -> BAD_REQUEST
    const disconnectedRouter = referenceMod.createReferenceRouter();
    const disconnectedCaller = disconnectedRouter.createCaller(createWebCtx());
    await expect(
      disconnectedCaller.upsert({
        zoteroKey: "HYDR1234",
        localPdfPath: "~/pdfs/hydrated.pdf",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // 2. Connect Zotero and verify hydration via ZoteroClient
    await database.db.insert(zoteroConnections).values({
      userId: ownerId,
      authMethod: "api_key",
      zoteroUserId: "998877",
      zoteroUsername: "researcher",
      apiKey: cryptoMod.encryptString("zotero-secret-api-key-1234", "zoteroConnections.apiKey"),
      keyLast4: "1234",
      lastVerifiedAt: new Date(),
    });
    await database.db.insert(appSettings).values({
      key: "boundZoteroUserId",
      value: "998877",
    });

    let fetchCount = 0;
    const zoteroClient = createZoteroClient({
      fetchFn: async (url) => {
        fetchCount += 1;
        expect(String(url)).toContain("/users/998877/items/HYDR1234");
        return new Response(
          JSON.stringify({
            key: "HYDR1234",
            version: 42,
            links: { alternate: { href: "https://www.zotero.org/researcher/items/HYDR1234" } },
            data: {
              key: "HYDR1234",
              version: 42,
              itemType: "conferencePaper",
              title: "Hydrated Conference Paper",
              creators: [{ creatorType: "author", firstName: "Ada", lastName: "Lovelace" }],
              date: "2025-07-01",
              proceedingsTitle: "ICML 2025",
              DOI: "https://doi.org/10.1000/Hydrated.1",
              abstractNote: "Hydrated secret abstract",
              tags: [{ tag: "hydration" }],
              collections: ["COL00009"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    const hydratedRouter = referenceMod.createReferenceRouter({ zoteroClient });
    const caller = hydratedRouter.createCaller(createWebCtx());

    const created = await caller.upsert({
      zoteroKey: "HYDR1234",
      localPdfPath: "~/pdfs/hydrated.pdf",
    });

    expect(fetchCount).toBe(1);
    expect(created).toMatchObject({
      zoteroKey: "HYDR1234",
      zoteroVersion: 42,
      zoteroUrl: "https://www.zotero.org/researcher/items/HYDR1234",
      itemType: "conferencePaper",
      title: "Hydrated Conference Paper",
      year: 2025,
      venue: "ICML 2025",
      doi: "10.1000/hydrated.1",
      abstract: "Hydrated secret abstract",
      localPdfPath: "~/pdfs/hydrated.pdf",
      tags: ["hydration"],
      zoteroCollectionKeys: ["COL00009"],
    });

    // Raw SQL check: abstract and localPdfPath stored encrypted
    const [rawRow] = await database.db
      .select({ abstract: references.abstract, localPdfPath: references.localPdfPath })
      .from(references)
      .where(eq(references.id, created.id));
    expect(rawRow?.abstract).toMatch(/^v1:/);
    expect(rawRow?.localPdfPath).toMatch(/^v1:/);

    // Subsequent upsert with same zoteroKey updates in place without re-fetching Zotero
    const updated = await caller.upsert({
      zoteroKey: "HYDR1234",
      localPdfPath: "~/pdfs/hydrated-v2.pdf",
    });
    expect(fetchCount).toBe(1);
    expect(updated.id).toBe(created.id);
    expect(updated.localPdfPath).toBe("~/pdfs/hydrated-v2.pdf");
  });

  it("exports maxDuration=60, sets Cache-Control: no-store, and refreshes stale lastActivity cookies", async () => {
    expect(routeMod.runtime).toBe("nodejs");
    expect(routeMod.maxDuration).toBe(60);

    const iat = Math.floor((Date.now() - 180_000) / 1_000);
    const staleActivity = iat * 1_000 + 1_000;
    const cookieHeader = await sessionTokenMod.sessionCookie({
      userId: ownerId,
      email: "integrator@example.test",
      sv: 1,
      lastActivity: staleActivity,
      iat,
      exp: iat + 7 * 24 * 60 * 60,
    });
    const cookiePair = cookieHeader.split(";", 1)[0]!;

    const response = await routeMod.GET(
      new Request("http://localhost/api/trpc/auth.me", {
        method: "GET",
        headers: { cookie: cookiePair },
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const refreshed = response.headers.get("Set-Cookie");
    expect(refreshed).toMatch(/^risetkit_session=/);
  });
});
