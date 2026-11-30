import { randomBytes, randomUUID } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import superjson from "superjson";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildContextBundle, estimateContextTokens, MAX_CONTEXT_BUNDLE_CHARS } from "@/lib/export/contextBundle";
import { filterArtifactsByType } from "@/lib/research/artifacts";
import {
  accessLogs,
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

const openTestDatabase = createTestDatabase();
let database: Awaited<ReturnType<typeof openTestDatabase>>;
let cryptoMod: typeof import("@/server/crypto");
let trpcMod: typeof import("@/server/api/trpc");
let researchMod: typeof import("@/server/api/routers/research");
let securityMod: typeof import("@/server/api/routers/security");
let advisingMod: typeof import("@/server/api/routers/advising");

type TRPCContext = Awaited<ReturnType<typeof import("@/server/api/trpc").createTRPCContext>>;

function buildCaller(ctx: TRPCContext) {
  const testRouter = trpcMod.createTRPCRouter({
    research: researchMod.researchRouter,
    security: securityMod.securityRouter,
    advising: advisingMod.advisingRouter,
  });
  const factory = initTRPC
    .context<TRPCContext>()
    .create({
      transformer: superjson,
      errorFormatter({ shape }) {
        return {
          ...shape,
          data: {
            ...shape.data,
            stack: undefined,
            retryAfterSeconds: undefined as number | undefined,
          },
        };
      },
    })
    .createCallerFactory(testRouter);
  return factory(ctx);
}

async function createOwner() {
  const { hashPassword } = await import("@/server/password");
  const [owner] = await database.db
    .insert(users)
    .values({
      name: "Test Owner",
      email: "owner@example.test",
      passwordHash: await hashPassword(randomBytes(24).toString("hex")),
      passwordChangedAt: new Date("2026-01-15T00:00:00Z"),
    })
    .returning();
  return owner;
}

async function createWebCaller(owner: typeof users.$inferSelect) {
  const token = createSessionToken({
    userId: owner.id,
    email: owner.email,
    sv: owner.sessionVersion,
  });
  const cookieHeader = (await sessionCookie(token)).split(";", 1)[0];
  const responseHeaders = new Headers();
  const ctx = await trpcMod.createTRPCContext({
    headers: new Headers({
      cookie: cookieHeader,
      "x-real-ip": "192.0.2.10",
    }),
    responseHeaders,
  });
  expect(cookieHeader.startsWith(`${SESSION_COOKIE}=`)).toBe(true);
  return { caller: buildCaller(ctx), responseHeaders };
}

async function createBearerCaller(rawToken: string) {
  const responseHeaders = new Headers();
  const ctx = await trpcMod.createTRPCContext({
    headers: new Headers({
      authorization: `Bearer ${rawToken}`,
      "x-real-ip": "192.0.2.20",
    }),
    responseHeaders,
  });
  return { caller: buildCaller(ctx), responseHeaders };
}

async function expectTrpcCode(promise: Promise<unknown>, code: TRPCError["code"]) {
  await expect(promise).rejects.toSatisfy(
    (err: unknown) => err instanceof TRPCError && err.code === code,
  );
}

beforeAll(async () => {
  database = await openTestDatabase();
  cryptoMod = await import("@/server/crypto");
  trpcMod = await import("@/server/api/trpc");
  researchMod = await import("@/server/api/routers/research");
  securityMod = await import("@/server/api/routers/security");
  advisingMod = await import("@/server/api/routers/advising");
});

beforeEach(async () => {
  const { db } = database;
  await db.batch([
    db.delete(paperReferences),
    db.delete(papers),
    db.delete(references),
    db.delete(advisingActionItems),
    db.delete(advisingNotes),
    db.delete(researches),
    db.delete(apiTokens),
    db.delete(zoteroConnections),
    db.delete(accessLogs),
    db.delete(appSettings),
    db.delete(users),
  ]);
});

describe("research router & encryption at rest", () => {
  it("encrypts all researches [ENC] columns with exact AADs, leaves zero plaintext in raw SQL, and normalizes empty strings to null", async () => {
    const owner = await createOwner();
    const { caller } = await createWebCaller(owner);

    const marker = `SECRET_${randomUUID()}`;
    const created = await caller.research.create({
      title: "Regional Rainfall Forecasting",
      slug: "rainfall-forecast-ml",
      abstract: `Abstract containing ${marker}`,
      keywords: ["Climate", "Transformer", "climate"],
      status: "active",
      isPrimaryFocus: true,
      sourceDocUrl: `https://docs.google.com/document/d/${marker}`,
      workspacePath: `/home/researcher/${marker}/workspace`,
      repoPath: `/home/researcher/${marker}/repo`,
      zoteroCollectionKey: "COL12345",
      zoteroCollectionName: "Rainfall Literature",
    });

    expect(created.keywords).toEqual(["Climate", "Transformer"]);

    const { artifact } = await caller.research.upsertArtifact({
      researchId: created.id,
      artifact: {
        label: `Diagram ${marker}`,
        type: "drawio",
        urlOrPath: `/home/researcher/${marker}/arch.drawio`,
        notes: `Notes ${marker}`,
      },
    });
    expect(artifact.type).toBe("drawio");

    // Raw-SQL proof: zero plaintext in any encrypted column and exact AAD matches scripts/reencrypt.ts
    const { rows } = await database.client.execute({
      sql: `SELECT abstract, source_doc_url, workspace_path, repo_path, artifacts FROM researches WHERE id = ?`,
      args: [created.id],
    });
    expect(rows).toHaveLength(1);
    const raw = rows[0] as unknown as Record<string, string>;

    const columnToAad = {
      abstract: "researches.abstract",
      source_doc_url: "researches.sourceDocUrl",
      workspace_path: "researches.workspacePath",
      repo_path: "researches.repoPath",
      artifacts: "researches.artifacts",
    } as const;

    for (const [col, aad] of Object.entries(columnToAad)) {
      expect(raw[col]).toMatch(/^v1:/);
      expect(raw[col]).not.toContain(marker);
      expect(cryptoMod.decryptString(raw[col], aad)).toContain(marker);
      expect(() => cryptoMod.decryptString(raw[col], "wrong.aad")).toThrow();
    }

    // Empty optional strings normalize to null before encrypting
    const updated = await caller.research.update({
      id: created.id,
      sourceDocUrl: "   ",
      workspacePath: "",
      repoPath: "",
    });
    expect(updated.sourceDocUrl).toBeNull();
    expect(updated.workspacePath).toBeNull();
    expect(updated.repoPath).toBeNull();

    const { rows: clearedRows } = await database.client.execute({
      sql: `SELECT source_doc_url, workspace_path, repo_path FROM researches WHERE id = ?`,
      args: [created.id],
    });
    expect(clearedRows[0]).toMatchObject({
      source_doc_url: null,
      workspace_path: null,
      repo_path: null,
    });
  });

  it("enforces isPrimaryFocus unique and active invariants, slug rename, filtering, and safe delete", async () => {
    const owner = await createOwner();
    const { caller } = await createWebCaller(owner);

    await expectTrpcCode(
      caller.research.create({
        title: "Invalid Primary Deferred",
        slug: "invalid-primary",
        status: "deferred",
        isPrimaryFocus: true,
      }),
      "BAD_REQUEST",
    );

    const first = await caller.research.create({
      title: "First Study",
      slug: "first-study",
      abstract: "First study abstract for search.",
      keywords: ["Vision", "Benchmark"],
      status: "active",
      isPrimaryFocus: true,
    });

    const second = await caller.research.create({
      title: "Second Study",
      slug: "second-study",
      abstract: "Second study abstract.",
      keywords: ["NLP"],
      status: "deferred",
      isPrimaryFocus: false,
    });

    // setPrimaryFocus promotes deferred target to active and clears previous primary focus
    const promoted = await caller.research.setPrimaryFocus({ id: second.id });
    expect(promoted.isPrimaryFocus).toBe(true);
    expect(promoted.status).toBe("active");

    const reloadedFirst = await caller.research.getBySlug({ slug: "first-study" });
    expect(reloadedFirst.isPrimaryFocus).toBe(false);

    // Moving primary focus away from active clears isPrimaryFocus atomically
    const archivedSecond = await caller.research.update({
      id: second.id,
      status: "archived",
    });
    expect(archivedSecond.status).toBe("archived");
    expect(archivedSecond.isPrimaryFocus).toBe(false);

    // Contradictory update rejected
    await expectTrpcCode(
      caller.research.update({
        id: first.id,
        status: "completed",
        isPrimaryFocus: true,
      }),
      "BAD_REQUEST",
    );

    // Slug rename returns updated slug; old slug returns NOT_FOUND; duplicate slug returns CONFLICT
    const renamed = await caller.research.update({
      id: first.id,
      slug: "first-study-v2",
      isPrimaryFocus: true,
    });
    expect(renamed.slug).toBe("first-study-v2");
    await expectTrpcCode(caller.research.getBySlug({ slug: "first-study" }), "NOT_FOUND");
    await expectTrpcCode(
      caller.research.update({ id: second.id, slug: "first-study-v2" }),
      "CONFLICT",
    );

    // Seed papers, shared reference, artifacts, and actions to verify counts + cascade delete
    const [paper] = await database.db
      .insert(papers)
      .values({ researchId: first.id, title: "Main Paper" })
      .returning();
    const [ref] = await database.db
      .insert(references)
      .values({ title: "Shared Reference" })
      .returning();
    await database.db.insert(paperReferences).values({
      paperId: paper.id,
      referenceId: ref.id,
      inSotaTable: true,
      relevanceNotes: cryptoMod.encryptString("Relevant", "paperReferences.relevanceNotes"),
    });
    await caller.advising.createAction({
      researchId: first.id,
      title: "Open task",
      status: "open",
    });
    await caller.advising.createAction({
      researchId: first.id,
      title: "In progress task",
      status: "in_progress",
    });
    await caller.advising.createAction({
      researchId: first.id,
      title: "Done task",
      status: "done",
    });
    await caller.research.upsertArtifact({
      researchId: first.id,
      artifact: { label: "Repo", type: "repo", urlOrPath: "~/code/first-study" },
    });

    const listAll = await caller.research.list({ status: "all" });
    expect(listAll.statusCounts).toEqual({
      active: 1,
      deferred: 0,
      completed: 0,
      archived: 1,
      all: 2,
    });
    expect(listAll.items[0]).toMatchObject({
      id: first.id,
      slug: "first-study-v2",
      isPrimaryFocus: true,
      artifactCount: 1,
      paperCount: 1,
      openActionCount: 2,
    });

    const searchByKeyword = await caller.research.list({ status: "all", search: "benchmark" });
    expect(searchByKeyword.items.map((item) => item.id)).toEqual([first.id]);

    // Delete requires exact slug confirmation, cascades papers/advising, keeps shared references intact
    await expectTrpcCode(
      caller.research.delete({ id: first.id, confirmSlug: "wrong-slug" }),
      "BAD_REQUEST",
    );
    const deleted = await caller.research.delete({
      id: first.id,
      confirmSlug: "first-study-v2",
    });
    expect(deleted).toEqual({ deleted: true, id: first.id, slug: "first-study-v2" });

    expect(await database.db.select().from(papers).where(eq(papers.researchId, first.id))).toEqual([]);
    expect(
      await database.db
        .select()
        .from(advisingActionItems)
        .where(eq(advisingActionItems.researchId, first.id)),
    ).toEqual([]);
    expect(await database.db.select().from(references).where(eq(references.id, ref.id))).toHaveLength(
      1,
    );
  });

  it("supports artifact CRUD, type filtering, and blocks dangerous schemes", async () => {
    const owner = await createOwner();
    const { caller } = await createWebCaller(owner);

    const research = await caller.research.create({
      title: "Artifact Study",
      slug: "artifact-study",
    });

    const added1 = await caller.research.upsertArtifact({
      researchId: research.id,
      artifact: {
        label: "System Architecture",
        type: "drawio",
        urlOrPath: "~/docs/arch.drawio",
        notes: "Primary overview diagram",
      },
    });
    const added2 = await caller.research.upsertArtifact({
      researchId: research.id,
      artifact: {
        label: "Draft Manuscript",
        type: "cloud_doc",
        urlOrPath: "https://docs.google.com/document/d/abc",
        notes: "   ",
      },
    });
    expect(added2.artifact.notes).toBeNull();

    // Update existing artifact in-place
    const updated = await caller.research.upsertArtifact({
      researchId: research.id,
      artifact: {
        id: added1.artifact.id,
        label: "System Architecture v2",
        type: "drawio",
        urlOrPath: "~/docs/arch-v2.drawio",
        notes: "Updated after review",
      },
    });
    expect(updated.artifacts).toHaveLength(2);
    expect(updated.artifacts[0]?.label).toBe("System Architecture v2");

    const drawioOnly = await caller.research.listArtifacts({
      researchId: research.id,
      type: "drawio",
    });
    expect(drawioOnly).toHaveLength(1);
    expect(filterArtifactsByType(updated.artifacts, "cloud_doc")).toHaveLength(1);

    // Dangerous javascript: URL rejected
    await expectTrpcCode(
      caller.research.upsertArtifact({
        researchId: research.id,
        artifact: {
          label: "Bad Link",
          type: "link",
          urlOrPath: "javascript:alert(1)",
        },
      }),
      "BAD_REQUEST",
    );

    const removed = await caller.research.deleteArtifact({
      researchId: research.id,
      artifactId: added1.artifact.id,
    });
    expect(removed.deleted).toBe(true);
    expect(removed.artifacts).toHaveLength(1);
  });
});

describe("contextBundle deterministic truncation & getContextBundle", () => {
  it("enforces the 6,000-char ceiling with deterministic priority order and ceil(chars/4) token estimate", () => {
    const baseResearch = {
      title: "Transformer Models for Regional Rainfall Forecasting",
      slug: "rainfall-forecast-ml",
      status: "active",
      isPrimaryFocus: true,
      abstract: "Evaluates spatiotemporal attention architectures for precipitation forecasting.",
      keywords: ["climate", "transformers"],
      sourceDocUrl: "https://docs.google.com/document/d/sample",
      workspacePath: "~/research/rainfall-forecast-ml",
      repoPath: "~/code/rainfall-forecast-ml",
      zoteroCollectionKey: "RAIN1234",
      zoteroCollectionName: "Rainfall Forecasting",
    };

    const artifacts = Array.from({ length: 4 }, (_, index) => ({
      id: `art-${index + 1}`,
      label: `Artifact ${index + 1}`,
      type: "drawio" as const,
      urlOrPath: `~/research/rainfall-forecast-ml/fig-${index + 1}.drawio`,
      notes: "Curated architecture figure for section 3.",
    }));

    const decisions = Array.from({ length: 5 }, (_, index) => ({
      sessionDate: `2026-03-0${index + 1}`,
      text: `Decision ${index + 1}: keep baseline horizon at 24h.`,
    }));

    const openActions = Array.from({ length: 7 }, (_, index) => ({
      id: `act-${index + 1}`,
      title: `Open action item ${index + 1} to validate station data`,
      status: index % 2 === 0 ? ("open" as const) : ("in_progress" as const),
      dueDate: `2026-04-0${index + 1}`,
    }));

    // Many long papers push total well past 6,000 chars -> papers truncate FIRST
    const papersList = Array.from({ length: 80 }, (_, index) => ({
      id: `paper-${index + 1}`,
      title: `Long Benchmark Paper Title Number ${index + 1} Evaluating Multi-Scale Precipitation Models`,
      type: "journal_article",
      status: "draft",
      refCount: 25 + index,
      sotaCount: 8,
    }));

    const bundle = buildContextBundle({
      research: baseResearch,
      artifacts,
      recentDecisions: decisions,
      openActions,
      papers: papersList,
    });

    expect(bundle.charCount).toBe(bundle.markdown.length);
    expect(bundle.markdown.length).toBeLessThanOrEqual(MAX_CONTEXT_BUNDLE_CHARS);
    expect(bundle.estimatedTokens).toBe(estimateContextTokens(bundle.markdown));
    expect(bundle.estimatedTokens).toBe(Math.ceil(bundle.markdown.length / 4));
    expect(bundle.truncated).toBe(true);

    // Higher-priority sections preserved in exact order
    const artifactsIndex = bundle.markdown.indexOf("## Files & Artifacts");
    const decisionsIndex = bundle.markdown.indexOf("## Recent Advising Decisions");
    const actionsIndex = bundle.markdown.indexOf("## Open Action Items");
    const papersIndex = bundle.markdown.indexOf("## Papers");
    expect(artifactsIndex).toBeGreaterThan(0);
    expect(decisionsIndex).toBeGreaterThan(artifactsIndex);
    expect(actionsIndex).toBeGreaterThan(decisionsIndex);
    expect(papersIndex).toBeGreaterThan(actionsIndex);

    // Last 3 advising decisions + overflow count, open actions + overflow count, papers + overflow count
    expect(bundle.markdown).toContain("Decision 3:");
    expect(bundle.markdown).not.toContain("Decision 4:");
    expect(bundle.markdown).toContain("+2 more decisions");
    expect(bundle.markdown).toContain("+2 more open actions");
    expect(bundle.markdown).toContain("more papers");

    // When artifacts fill almost the entire ceiling, papers are dropped first while header + artifacts remain
    const hugeArtifacts = Array.from({ length: 60 }, (_, index) => ({
      id: `big-${index}`,
      label: `Large Curated Workspace Artifact ${index}`,
      type: "link" as const,
      urlOrPath: `https://example.test/very/long/path/segment/${index}/architecture-specification`,
      notes: "Detailed relevance note describing why this artifact matters for reproducibility.",
    }));
    const tightBundle = buildContextBundle({
      research: baseResearch,
      artifacts: hugeArtifacts,
      recentDecisions: decisions,
      openActions,
      papers: papersList,
    });
    expect(tightBundle.markdown.length).toBeLessThanOrEqual(MAX_CONTEXT_BUNDLE_CHARS);
    expect(tightBundle.markdown).toContain("## Files & Artifacts");
    expect(tightBundle.markdown).toContain("more artifacts");
    expect(tightBundle.markdown).not.toContain("## Papers");
  });

  it("resolves getContextBundle by slug, researchId, or primary focus fallback", async () => {
    const owner = await createOwner();
    const { caller } = await createWebCaller(owner);

    const primary = await caller.research.create({
      title: "Primary Context Study",
      slug: "primary-context-study",
      abstract: "Primary abstract text.",
      isPrimaryFocus: true,
    });
    await caller.advising.createNote({
      researchId: primary.id,
      sessionDate: "2026-03-10",
      title: "Review meeting",
      summary: "Summary",
      decisions: ["Use k-fold validation"],
      actionItems: [{ title: "Re-run baseline", status: "open", dueDate: "2026-03-20" }],
    });

    const viaFallback = await caller.research.getContextBundle();
    expect(viaFallback.researchId).toBe(primary.id);
    expect(viaFallback.slug).toBe("primary-context-study");
    expect(viaFallback.markdown).toContain("Use k-fold validation");
    expect(viaFallback.markdown).toContain("Re-run baseline");
    expect(viaFallback.estimatedTokens).toBe(Math.ceil(viaFallback.markdown.length / 4));

    const viaSlug = await caller.research.getContextBundle({ slug: "primary-context-study" });
    expect(viaSlug.researchId).toBe(primary.id);

    const viaId = await caller.research.getContextBundle({ researchId: primary.id });
    expect(viaId.slug).toBe("primary-context-study");

    // Clearing primary focus causes fallback without slug/researchId to return NOT_FOUND
    await caller.research.setPrimaryFocus({ id: primary.id, isPrimaryFocus: false });
    await expectTrpcCode(caller.research.getContextBundle(), "NOT_FOUND");
  });
});

describe("security router, token lifecycle & webOnlyProcedure enforcement", () => {
  it("manages tokens with Cache-Control: no-store, immediate lastUsedAt update, audit logs, and blocks Bearer on webOnlyProcedure", async () => {
    const owner = await createOwner();
    const { caller: webCaller, responseHeaders: createHeaders } = await createWebCaller(owner);

    // Initial overview
    const initialOverview = await webCaller.security.getOverview();
    expect(initialOverview).toMatchObject({
      idleTimeoutMinutes: 30,
      onboardingDismissed: false,
      activeTokenCount: 0,
      zoteroConnected: false,
      researchCount: 0,
      anyTokenUsed: false,
    });
    expect(initialOverview.passwordChangedAt).toEqual(new Date("2026-01-15T00:00:00Z"));

    // Settings mutations
    expect(await webCaller.security.setIdleTimeout({ minutes: 60 })).toEqual({
      idleTimeoutMinutes: 60,
    });
    expect(await webCaller.security.setIdleTimeout({ minutes: null })).toEqual({
      idleTimeoutMinutes: 0,
    });
    expect(await webCaller.security.setOnboardingDismissed({ dismissed: true })).toEqual({
      onboardingDismissed: true,
    });

    // Create token: returns plaintext once, sets Cache-Control: no-store, never leaks hash in listTokens
    const createdToken = await webCaller.security.createToken({ label: "work-laptop" });
    expect(createdToken.token).toMatch(/^rsk_[0-9a-f]{40}$/);
    expect(createdToken.tokenPrefix).toBe(createdToken.token.slice(0, 10));
    expect(createHeaders.get("cache-control")).toBe("no-store");
    expect("tokenHash" in createdToken).toBe(false);

    const listedTokens = await webCaller.security.listTokens();
    expect(listedTokens).toHaveLength(1);
    expect(listedTokens[0]).toMatchObject({
      id: createdToken.id,
      label: "work-laptop",
      tokenPrefix: createdToken.tokenPrefix,
      lastUsedAt: null,
      revokedAt: null,
    });
    expect("tokenHash" in listedTokens[0]).toBe(false);
    expect("token" in listedTokens[0]).toBe(false);

    // Before first Bearer call: activeTokenCount = 1, anyTokenUsed = false
    const midOverview = await webCaller.security.getOverview();
    expect(midOverview.activeTokenCount).toBe(1);
    expect(midOverview.anyTokenUsed).toBe(false);
    expect(midOverview.idleTimeoutMinutes).toBe(0);
    expect(midOverview.onboardingDismissed).toBe(true);

    // Bearer token call updates lastUsedAt immediately and flips anyTokenUsed = true
    const { caller: bearerCaller } = await createBearerCaller(createdToken.token);
    const createdViaToken = await bearerCaller.research.create({
      title: "Agent Created Research",
      slug: "agent-created-research",
    });

    const afterUseOverview = await webCaller.security.getOverview();
    expect(afterUseOverview.anyTokenUsed).toBe(true);
    expect(afterUseOverview.researchCount).toBe(1);

    // Bearer token receives FORBIDDEN on all webOnlyProcedure endpoints
    await expectTrpcCode(
      bearerCaller.research.delete({ id: createdViaToken.id, confirmSlug: "agent-created-research" }),
      "FORBIDDEN",
    );
    await expectTrpcCode(bearerCaller.security.getOverview(), "FORBIDDEN");
    await expectTrpcCode(bearerCaller.security.setIdleTimeout({ minutes: 15 }), "FORBIDDEN");
    await expectTrpcCode(
      bearerCaller.security.setOnboardingDismissed({ dismissed: false }),
      "FORBIDDEN",
    );
    await expectTrpcCode(bearerCaller.security.listTokens(), "FORBIDDEN");
    await expectTrpcCode(bearerCaller.security.createToken({ label: "nope" }), "FORBIDDEN");
    await expectTrpcCode(bearerCaller.security.rotateToken({ id: createdToken.id }), "FORBIDDEN");
    await expectTrpcCode(bearerCaller.security.revokeToken({ id: createdToken.id }), "FORBIDDEN");
    await expectTrpcCode(bearerCaller.security.listAuditLogs(), "FORBIDDEN");

    // Rotate token atomically revokes old token, creates new token with same label, sets no-store
    const { caller: webRotateCaller, responseHeaders: rotateHeaders } = await createWebCaller(owner);
    const rotated = await webRotateCaller.security.rotateToken({ id: createdToken.id });
    expect(rotated.token).toMatch(/^rsk_[0-9a-f]{40}$/);
    expect(rotated.token).not.toBe(createdToken.token);
    expect(rotated.label).toBe("work-laptop");
    expect(rotated.revokedTokenId).toBe(createdToken.id);
    expect(rotateHeaders.get("cache-control")).toBe("no-store");

    // Old token is now rejected with UNAUTHORIZED; new token succeeds
    const { caller: oldBearerCaller } = await createBearerCaller(createdToken.token);
    await expectTrpcCode(oldBearerCaller.research.list(), "UNAUTHORIZED");

    const { caller: newBearerCaller } = await createBearerCaller(rotated.token);
    const researchList = await newBearerCaller.research.list();
    expect(researchList.items).toHaveLength(1);

    // Revoke replacement token
    const revoked = await webCaller.security.revokeToken({ id: rotated.id });
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    const { caller: revokedBearerCaller } = await createBearerCaller(rotated.token);
    await expectTrpcCode(revokedBearerCaller.research.list(), "UNAUTHORIZED");

    // Audit log records token_created, agent_mutation, token_rotated, token_revoked ordered newest first
    const logs = await webCaller.security.listAuditLogs();
    const actions = logs.map((row) => row.action);
    expect(actions).toContain("token_created");
    expect(actions).toContain("agent_mutation");
    expect(actions).toContain("token_rotated");
    expect(actions).toContain("token_revoked");
    expect(logs[0]?.action).toBe("token_revoked");
  });
});
