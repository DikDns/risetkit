import { randomUUID } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import superjson from "superjson";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  addSotaColumn,
  DEFAULT_PROPOSED_ROW_LABEL,
  DEFAULT_SOTA_COLUMNS,
  hideSotaColumn,
  renameSotaColumn,
  reorderSotaColumns,
  restoreSotaColumn,
} from "@/lib/sota/columns";
import { parseConflictPayload } from "@/lib/sota/conflict";
import {
  accessLogs,
  paperReferences,
  papers,
  references,
  researches,
  users,
} from "@/server/db/schema";
import { createTestDatabase } from "./database";

const openTestDatabase = createTestDatabase();

let database: Awaited<ReturnType<typeof openTestDatabase>>;
let cryptoMod: typeof import("@/server/crypto");
let trpcMod: typeof import("@/server/api/trpc");
let paperRouterMod: typeof import("@/server/api/routers/paper");
let referenceRouterMod: typeof import("@/server/api/routers/reference");

type TestCaller = ReturnType<typeof buildCaller>;

function buildCaller(auth: Awaited<ReturnType<typeof trpcMod.createTRPCContext>>["auth"]) {
  const appRouter = trpcMod.createTRPCRouter({
    paper: paperRouterMod.paperRouter,
    reference: referenceRouterMod.referenceRouter,
  });
  const t = initTRPC
    .context<Awaited<ReturnType<typeof trpcMod.createTRPCContext>>>()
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
    });
  const createCaller = t.createCallerFactory(appRouter);
  return createCaller({
    db: database.db,
    headers: new Headers(),
    responseHeaders: new Headers(),
    auth,
    sessionToken: null,
  });
}

let ownerId = "";
let webCaller: TestCaller;
let apiCaller: TestCaller;

async function createResearch(overrides: Partial<typeof researches.$inferInsert> = {}) {
  const id = overrides.id ?? randomUUID();
  const slug = overrides.slug ?? `study-${id.slice(0, 8)}`;
  const [row] = await database.db
    .insert(researches)
    .values({
      id,
      slug,
      title: overrides.title ?? "Regional Rainfall Forecasting",
      abstract: cryptoMod.encryptString("Encrypted study abstract", "researches.abstract"),
      zoteroCollectionKey: overrides.zoteroCollectionKey ?? "COL_ROOT",
      zoteroCollectionName: overrides.zoteroCollectionName ?? "Rainfall Literature",
      ...overrides,
    })
    .returning();
  return row!;
}

async function catchTrpcError(promise: Promise<unknown>): Promise<TRPCError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof TRPCError) return error;
    throw error;
  }
  throw new Error("Expected TRPCError to be thrown");
}

beforeAll(async () => {
  database = await openTestDatabase();
  cryptoMod = await import("@/server/crypto");
  trpcMod = await import("@/server/api/trpc");
  paperRouterMod = await import("@/server/api/routers/paper");
  referenceRouterMod = await import("@/server/api/routers/reference");
});

beforeEach(async () => {
  const { db } = database;
  await db.batch([
    db.delete(paperReferences),
    db.delete(papers),
    db.delete(references),
    db.delete(researches),
    db.delete(accessLogs),
    db.delete(users),
  ]);

  ownerId = randomUUID();
  await db.insert(users).values({
    id: ownerId,
    email: "owner@example.test",
    name: "Test Owner",
    passwordHash: "fixture-hash",
  });

  webCaller = buildCaller({
    type: "web_session",
    userId: ownerId,
    email: "owner@example.test",
    sv: 1,
    lastActivity: Date.now(),
    idleTimeoutMinutes: 30,
  });

  apiCaller = buildCaller({
    type: "api_token",
    userId: ownerId,
    tokenId: randomUUID(),
    tokenPrefix: "rsk_abcdef",
    tokenLabel: "work-laptop",
  });
});

describe("SOTA column helpers", () => {
  it("supports non-destructive hide, restore, add, rename, reorder and blocks hiding last visible", () => {
    let cols = addSotaColumn(DEFAULT_SOTA_COLUMNS, { key: "latency_ms", label: "Latency (ms)" });
    expect(cols).toHaveLength(6);

    cols = renameSotaColumn(cols, "method", "Architecture");
    expect(cols[0]?.label).toBe("Architecture");

    cols = hideSotaColumn(cols, "gap");
    expect(cols.find((c) => c.key === "gap")?.hidden).toBe(true);

    cols = restoreSotaColumn(cols, "gap");
    expect(cols.find((c) => c.key === "gap")?.hidden).toBeUndefined();

    const reversedKeys = [...cols.map((c) => c.key)].reverse();
    cols = reorderSotaColumns(cols, reversedKeys);
    expect(cols.map((c) => c.key)).toEqual(reversedKeys);

    const single = [{ key: "method", label: "Method" }];
    expect(() => hideSotaColumn(single, "method")).toThrow(/At least one SOTA column/);
    expect(() => addSotaColumn(single, { key: "Invalid-Key", label: "Bad" })).toThrow();
  });
});

describe("Encryption at rest & exact AAD compliance", () => {
  it("encrypts all 7 paper/reference/paperReference [ENC] columns with exact reencrypt.ts AADs and zero plaintext in raw SQL", async () => {
    const marker = `SECRET_${randomUUID()}`;
    const research = await createResearch();

    const paper = await webCaller.paper.create({
      researchId: research.id,
      title: "Transformer Benchmark Paper",
      type: "journal_article",
      status: "draft",
      abstract: `Paper abstract ${marker}`,
      docUrl: `https://docs.example.test/${marker}`,
      proposedRow: {
        label: `Proposed ${marker}`,
        cells: { method: `Hybrid ${marker}` },
      },
    });

    const ref = await webCaller.reference.upsert({
      title: "Baseline Study 2024",
      doi: `https://doi.org/10.1234/TEST.${marker.slice(-6)}`,
      abstract: `Reference abstract ${marker}`,
      localPdfPath: `/home/researcher/pdfs/${marker}.pdf`,
    });
    expect(ref.doi).toBe(`10.1234/test.${marker.slice(-6).toLowerCase()}`);

    const link = await webCaller.reference.link({
      paperId: paper.id,
      referenceId: ref.id,
      inSotaTable: true,
      relevanceNotes: `Relevance note ${marker}`,
    });

    await webCaller.reference.patchSotaField({
      paperReferenceId: link.id,
      key: "method",
      value: `SOTA method ${marker}`,
      expectedUpdatedAt: link.updatedAt.getTime(),
    });

    const rawPaper = (
      await database.client.execute({
        sql: "SELECT abstract, doc_url, proposed_row FROM papers WHERE id = ?",
        args: [paper.id],
      })
    ).rows[0] as unknown as { abstract: string; doc_url: string; proposed_row: string };

    const rawRef = (
      await database.client.execute({
        sql: 'SELECT abstract, local_pdf_path FROM "references" WHERE id = ?',
        args: [ref.id],
      })
    ).rows[0] as unknown as { abstract: string; local_pdf_path: string };

    const rawPaperRef = (
      await database.client.execute({
        sql: "SELECT sota_fields, relevance_notes FROM paper_references WHERE id = ?",
        args: [link.id],
      })
    ).rows[0] as unknown as { sota_fields: string; relevance_notes: string };

    const cipherEntries: Array<[string, string]> = [
      ["papers.abstract", rawPaper.abstract],
      ["papers.docUrl", rawPaper.doc_url],
      ["papers.proposedRow", rawPaper.proposed_row],
      ["references.abstract", rawRef.abstract],
      ["references.localPdfPath", rawRef.local_pdf_path],
      ["paperReferences.sotaFields", rawPaperRef.sota_fields],
      ["paperReferences.relevanceNotes", rawPaperRef.relevance_notes],
    ];

    for (const [aad, ciphertext] of cipherEntries) {
      expect(ciphertext).toMatch(/^v1:/);
      expect(ciphertext).not.toContain(marker);
      const decrypted = cryptoMod.decryptString(ciphertext, aad);
      expect(decrypted).toContain(marker);
      expect(() => cryptoMod.decryptString(ciphertext, "wrong.aad")).toThrow();
    }

    // Empty optional strings must normalize to SQL NULL rather than encrypted empty strings
    const emptyPaper = await webCaller.paper.create({
      researchId: research.id,
      title: "Empty Optional Fields Paper",
      abstract: "   ",
      docUrl: "",
      zoteroCollectionKey: "  ",
    });
    expect(emptyPaper.abstract).toBeNull();
    expect(emptyPaper.docUrl).toBeNull();
    expect(emptyPaper.zoteroCollectionKey).toBeNull();

    const rawEmpty = (
      await database.client.execute({
        sql: "SELECT abstract, doc_url FROM papers WHERE id = ?",
        args: [emptyPaper.id],
      })
    ).rows[0] as unknown as { abstract: string | null; doc_url: string | null };
    expect(rawEmpty.abstract).toBeNull();
    expect(rawEmpty.doc_url).toBeNull();
  });
});

describe("Paper CRUD, inheritance & SOTA columns", () => {
  it("lists papers with counts, exposes parent research Zotero inheritance, and protects SOTA columns", async () => {
    const research = await createResearch({
      slug: "rainfall-ml",
      title: "Rainfall Forecasting",
      zoteroCollectionKey: "PARENT_COL",
      zoteroCollectionName: "Parent Collection",
    });

    const inheritedPaper = await webCaller.paper.create({
      researchId: research.id,
      title: "Literature Review",
      type: "journal_article",
      status: "draft",
    });
    const overridePaper = await webCaller.paper.create({
      researchId: research.id,
      title: "Conference Submission",
      type: "conference_paper",
      status: "submitted",
      zoteroCollectionKey: "PAPER_COL",
      zoteroCollectionName: "Conference Refs",
    });

    const ref1 = await webCaller.reference.upsert({ title: "Ref One" });
    const ref2 = await webCaller.reference.upsert({ title: "Ref Two" });
    const link1 = await webCaller.reference.link({
      paperId: inheritedPaper.id,
      referenceId: ref1.id,
      inSotaTable: true,
    });
    await webCaller.reference.link({
      paperId: inheritedPaper.id,
      referenceId: ref2.id,
      inSotaTable: false,
    });

    const listAll = await webCaller.paper.list({ researchId: research.id });
    expect(listAll).toHaveLength(2);
    const listedInherited = listAll.find((p) => p.id === inheritedPaper.id);
    expect(listedInherited?.refCount).toBe(2);
    expect(listedInherited?.sotaCount).toBe(1);

    const listFiltered = await webCaller.paper.list({
      researchId: research.id,
      type: "conference_paper",
      status: "submitted",
    });
    expect(listFiltered.map((p) => p.id)).toEqual([overridePaper.id]);

    const gotInherited = await webCaller.paper.get({ id: inheritedPaper.id });
    expect(gotInherited.refCount).toBe(2);
    expect(gotInherited.sotaCount).toBe(1);
    expect(gotInherited.zoteroCollectionSource).toBe("inherited");
    expect(gotInherited.effectiveZoteroCollectionKey).toBe("PARENT_COL");
    expect(gotInherited.effectiveZoteroCollectionName).toBe("Parent Collection");
    expect(gotInherited.research).toEqual({
      id: research.id,
      slug: "rainfall-ml",
      title: "Rainfall Forecasting",
      zoteroCollectionKey: "PARENT_COL",
      zoteroCollectionName: "Parent Collection",
    });

    const gotOverride = await webCaller.paper.get({ id: overridePaper.id });
    expect(gotOverride.zoteroCollectionSource).toBe("override");
    expect(gotOverride.effectiveZoteroCollectionKey).toBe("PAPER_COL");

    // Store SOTA cell value in "gap", then hide "gap", verify data survives and reappears on restore
    await webCaller.reference.patchSotaField({
      paperReferenceId: link1.id,
      key: "gap",
      value: "High memory footprint on long sequences",
      expectedUpdatedAt: link1.updatedAt,
    });

    const hiddenGapColumns = [
      ...DEFAULT_SOTA_COLUMNS.map((c) => (c.key === "gap" ? { ...c, hidden: true } : c)),
      { key: "compute_cost", label: "Compute Cost" },
    ];
    const updatedCols = await webCaller.paper.updateSotaColumns({
      paperId: inheritedPaper.id,
      columns: hiddenGapColumns,
    });
    expect(updatedCols.sotaColumns.find((c) => c.key === "gap")?.hidden).toBe(true);
    expect(updatedCols.sotaColumns.find((c) => c.key === "compute_cost")?.label).toBe("Compute Cost");

    const rowsWhileHidden = await webCaller.reference.listForPaper({
      paperId: inheritedPaper.id,
      sotaFilter: "in_sota",
    });
    expect(rowsWhileHidden[0]?.sotaFields.gap).toBe("High memory footprint on long sequences");

    // Restore "gap" non-destructively
    await webCaller.paper.updateSotaColumns({
      paperId: inheritedPaper.id,
      columns: updatedCols.sotaColumns.map((c) => (c.key === "gap" ? { key: c.key, label: c.label } : c)),
    });
    const rowsRestored = await webCaller.reference.listForPaper({
      paperId: inheritedPaper.id,
      sotaFilter: "in_sota",
    });
    expect(rowsRestored[0]?.sotaFields.gap).toBe("High memory footprint on long sequences");

    // Refuse hiding the last visible column
    const allHiddenErr = await catchTrpcError(
      webCaller.paper.updateSotaColumns({
        paperId: inheritedPaper.id,
        columns: DEFAULT_SOTA_COLUMNS.map((c) => ({ ...c, hidden: true })),
      }),
    );
    expect(allHiddenErr.code).toBe("BAD_REQUEST");

    // Refuse invalid custom column keys
    const invalidKeyErr = await catchTrpcError(
      webCaller.paper.updateSotaColumns({
        paperId: inheritedPaper.id,
        columns: [{ key: "9bad-key", label: "Bad" }],
      }),
    );
    expect(invalidKeyErr.code).toBe("BAD_REQUEST");
  });
});

describe("Optimistic concurrency (stale-save guard) on SOTA & Proposed Row", () => {
  it("rejects reversed-order stale patchSotaField with structured CONFLICT and permits force overwrite", async () => {
    const research = await createResearch();
    const paper = await webCaller.paper.create({ researchId: research.id, title: "Concurrency Paper" });
    const ref = await webCaller.reference.upsert({ title: "Attention Paper" });
    const link = await webCaller.reference.link({
      paperId: paper.id,
      referenceId: ref.id,
      inSotaTable: true,
    });

    const initialUpdatedAt = link.updatedAt;

    // Tab A / Agent saves first
    const firstSave = await apiCaller.reference.patchSotaField({
      paperReferenceId: link.id,
      key: "method",
      value: "Temporal Fusion Transformer",
      expectedUpdatedAt: initialUpdatedAt.toISOString(),
    });
    expect(firstSave.sotaFields.method).toBe("Temporal Fusion Transformer");
    expect(firstSave.updatedAt.getTime()).toBeGreaterThan(initialUpdatedAt.getTime());

    // Tab B sends a stale write using the older timestamp
    const conflictErr = await catchTrpcError(
      webCaller.reference.patchSotaField({
        paperReferenceId: link.id,
        key: "method",
        value: "Stale LSTM Draft",
        expectedUpdatedAt: initialUpdatedAt.getTime(),
      }),
    );
    expect(conflictErr.code).toBe("CONFLICT");

    const parsedFromMessage = parseConflictPayload(conflictErr.message);
    const parsedFromError = parseConflictPayload(conflictErr);
    expect(parsedFromMessage).toEqual(parsedFromError);
    expect(parsedFromMessage).toEqual({
      type: "sota_field_conflict",
      paperReferenceId: link.id,
      columnKey: "method",
      latestValue: "Temporal Fusion Transformer",
      latestSotaFields: { method: "Temporal Fusion Transformer" },
      updatedAt: firstSave.updatedAt.toISOString(),
      updatedAtMs: firstSave.updatedAt.getTime(),
    });

    // Verify DB was NOT clobbered
    const [afterConflict] = await webCaller.reference.listForPaper({ paperId: paper.id });
    expect(afterConflict?.sotaFields.method).toBe("Temporal Fusion Transformer");

    // Explicit force: true overwrite succeeds
    const forced = await webCaller.reference.patchSotaField({
      paperReferenceId: link.id,
      key: "method",
      value: "Reconciled Hybrid Model",
      expectedUpdatedAt: initialUpdatedAt.getTime(),
      force: true,
    });
    expect(forced.sotaFields.method).toBe("Reconciled Hybrid Model");

    // Subsequent edit with latest updatedAt preserves other columns
    const secondCol = await webCaller.reference.patchSotaField({
      paperReferenceId: link.id,
      key: "dataset",
      value: "ERA5 Hourly",
      expectedUpdatedAt: forced.updatedAt.toISOString(),
    });
    expect(secondCol.sotaFields).toEqual({
      method: "Reconciled Hybrid Model",
      dataset: "ERA5 Hourly",
    });
  });

  it("rejects stale patchProposedCell (label & cell) with CONFLICT and permits force overwrite", async () => {
    const research = await createResearch();
    const paper = await webCaller.paper.create({ researchId: research.id, title: "Proposed Row Paper" });
    const t0 = paper.updatedAt;

    const first = await webCaller.paper.patchProposedCell({
      paperId: paper.id,
      key: "method",
      value: "Sparse Graph Attention",
      expectedUpdatedAt: t0.getTime(),
    });
    expect(first.proposedRow).toEqual({
      label: DEFAULT_PROPOSED_ROW_LABEL,
      cells: { method: "Sparse Graph Attention" },
    });

    // Stale label update with t0 must CONFLICT
    const conflictErr = await catchTrpcError(
      webCaller.paper.patchProposedCell({
        paperId: paper.id,
        label: "Stale Label",
        expectedUpdatedAt: t0.toISOString(),
      }),
    );
    expect(conflictErr.code).toBe("CONFLICT");
    expect(parseConflictPayload(conflictErr)).toEqual({
      type: "proposed_cell_conflict",
      paperId: paper.id,
      field: "label",
      latestValue: DEFAULT_PROPOSED_ROW_LABEL,
      latestProposedRow: first.proposedRow,
      updatedAt: first.updatedAt.toISOString(),
      updatedAtMs: first.updatedAt.getTime(),
    });

    // Force overwrite succeeds
    const forced = await webCaller.paper.patchProposedCell({
      paperId: paper.id,
      label: "Our Proposed Study",
      expectedUpdatedAt: t0.getTime(),
      force: true,
    });
    expect(forced.proposedRow).toEqual({
      label: "Our Proposed Study",
      cells: { method: "Sparse Graph Attention" },
    });
  });
});

describe("SOTA ordering & MAX+1 initialization", () => {
  it("initializes MAX+1 sotaOrder on inSotaTable toggle and reorders deterministically", async () => {
    const research = await createResearch();
    const paper = await webCaller.paper.create({ researchId: research.id, title: "Ordering Paper" });
    const r1 = await webCaller.reference.upsert({ title: "Study A" });
    const r2 = await webCaller.reference.upsert({ title: "Study B" });
    const r3 = await webCaller.reference.upsert({ title: "Study C" });

    const l1 = await webCaller.reference.link({ paperId: paper.id, referenceId: r1.id, inSotaTable: true });
    const l2 = await webCaller.reference.link({ paperId: paper.id, referenceId: r2.id, inSotaTable: false });
    const l3 = await webCaller.reference.link({ paperId: paper.id, referenceId: r3.id, inSotaTable: true });

    expect(l1.sotaOrder).toBe(1);
    expect(l2.sotaOrder).toBe(0);
    expect(l3.sotaOrder).toBe(2);

    // Idempotent re-link returns existing row without duplicating
    const duplicateLink = await webCaller.reference.link({ paperId: paper.id, referenceId: r1.id });
    expect(duplicateLink.created).toBe(false);
    expect(duplicateLink.id).toBe(l1.id);

    // Toggling l2 ON assigns MAX+1 (= 3)
    const promoted = await webCaller.reference.updatePaperRef({
      id: l2.id,
      inSotaTable: true,
      readStatus: "read",
      verificationStatus: "verified",
      citedInSections: ["Section 2", "Section 4"],
    });
    expect(promoted.sotaOrder).toBe(3);

    // Filter by citedSection, readStatus, verificationStatus
    const filtered = await webCaller.reference.listForPaper({
      paperId: paper.id,
      sotaFilter: "in_sota",
      readStatus: "read",
      verificationStatus: "verified",
      citedSection: "Section 2",
    });
    expect(filtered.map((item) => item.id)).toEqual([l2.id]);

    // Reorder atomically
    await webCaller.reference.reorderSota({
      paperId: paper.id,
      orderedPaperRefIds: [l3.id, l1.id, l2.id],
    });
    const ordered = await webCaller.reference.listForPaper({
      paperId: paper.id,
      sotaFilter: "in_sota",
    });
    expect(ordered.map((item) => ({ id: item.id, order: item.sotaOrder }))).toEqual([
      { id: l3.id, order: 1 },
      { id: l1.id, order: 2 },
      { id: l2.id, order: 3 },
    ]);

    // Reject duplicate IDs and incomplete membership
    expect(
      (await catchTrpcError(
        webCaller.reference.reorderSota({ paperId: paper.id, orderedPaperRefIds: [l1.id, l1.id] }),
      )).code,
    ).toBe("BAD_REQUEST");
    expect(
      (await catchTrpcError(
        webCaller.reference.reorderSota({ paperId: paper.id, orderedPaperRefIds: [l1.id, l2.id] }),
      )).code,
    ).toBe("BAD_REQUEST");
  });
});

describe("webOnlyProcedure & guarded delete with ON DELETE RESTRICT", () => {
  it("blocks Bearer token on hard deletes, returns linkedPapers CONFLICT, enforces RESTRICT, and preserves shared refs on paper delete", async () => {
    const research = await createResearch({ slug: "climate-ai" });
    const paper1 = await webCaller.paper.create({ researchId: research.id, title: "Paper Alpha" });
    const paper2 = await webCaller.paper.create({ researchId: research.id, title: "Paper Beta" });
    const ref = await webCaller.reference.upsert({ title: "Shared Reference" });

    await webCaller.reference.link({ paperId: paper1.id, referenceId: ref.id });
    await webCaller.reference.link({ paperId: paper2.id, referenceId: ref.id });

    // Bearer API token MUST get FORBIDDEN on webOnlyProcedure hard deletes
    expect((await catchTrpcError(apiCaller.reference.delete({ id: ref.id }))).code).toBe("FORBIDDEN");
    expect((await catchTrpcError(apiCaller.paper.delete({ id: paper1.id }))).code).toBe("FORBIDDEN");

    // Bearer API token succeeds on protectedProcedure and writes agent_mutation audit log
    await apiCaller.paper.update({ id: paper1.id, status: "review" });
    const agentLogs = await database.db
      .select()
      .from(accessLogs)
      .where(eq(accessLogs.action, "agent_mutation"));
    expect(agentLogs).toHaveLength(1);
    expect(agentLogs[0]?.target).toBe(`paper:${paper1.id}`);

    // Guarded delete returns CONFLICT with structured linkedPapers[]
    const blockedErr = await catchTrpcError(webCaller.reference.delete({ id: ref.id }));
    expect(blockedErr.code).toBe("CONFLICT");
    expect(parseConflictPayload(blockedErr)).toEqual({
      type: "reference_delete_blocked",
      referenceId: ref.id,
      linkedPapers: [
        { paperId: paper1.id, paperTitle: "Paper Alpha", researchId: research.id, researchSlug: "climate-ai" },
        { paperId: paper2.id, paperTitle: "Paper Beta", researchId: research.id, researchSlug: "climate-ai" },
      ],
    });

    // ON DELETE RESTRICT DB backstop prevents raw SQL deletion while linked
    await expect(
      database.db.delete(references).where(eq(references.id, ref.id)),
    ).rejects.toMatchObject({
      cause: { message: expect.stringContaining("FOREIGN KEY constraint failed") },
    });

    // Deleting paper1 cascades paperReferences but preserves shared reference
    await webCaller.paper.delete({ id: paper1.id });
    const refAfterPaperDelete = await webCaller.reference.get({ id: ref.id });
    expect(refAfterPaperDelete.linkedPapers).toEqual([
      { paperId: paper2.id, paperTitle: "Paper Beta", researchId: research.id, researchSlug: "climate-ai" },
    ]);

    // Unlink remaining paper2 -> reference still exists, then delete succeeds
    await webCaller.reference.unlink({ paperId: paper2.id, referenceId: ref.id });
    const unlinkedRef = await webCaller.reference.get({ id: ref.id });
    expect(unlinkedRef.linkedPapers).toEqual([]);

    const deleted = await webCaller.reference.delete({ id: ref.id });
    expect(deleted).toEqual({ deleted: true, id: ref.id });
  });
});

describe("Global Library pagination, conditional-SUM facets & json_each search", () => {
  it("paginates 50 rows, computes conditional-SUM facets, searches authors/tags via json_each, omits abstract, and tracks locallyModifiedAt", async () => {
    const research = await createResearch();
    const paper = await webCaller.paper.create({ researchId: research.id, title: "Survey Paper" });

    // Seed 65 references with known distributions
    const insertedIds: string[] = [];
    const baseTime = Date.now() - 100_000;

    for (let i = 0; i < 65; i += 1) {
      const id = `ref-${String(i).padStart(3, "0")}`;
      insertedIds.push(id);
      const isLocalOnly = i < 10; // 10 local_only
      const isTrashed = i >= 10 && i < 15; // 5 trashed
      const hasPdf = i % 5 === 0; // 13 has_pdf
      const isSpecial = i === 0;

      await database.db.insert(references).values({
        id,
        zoteroKey: isLocalOnly ? null : `ZKEY${String(i).padStart(4, "0")}`,
        zoteroUrl: isLocalOnly ? null : `https://www.zotero.org/users/1/items/ZKEY${String(i).padStart(4, "0")}`,
        title: isSpecial ? "Spatiotemporal Precipitation Modeling" : `Academic Study #${i}`,
        authors: isSpecial
          ? [{ firstName: "Elena", lastName: "Vance" }]
          : [{ firstName: "Alex", lastName: `Author${i}` }],
        venue: isSpecial ? "Journal of Hydrology" : "Proceedings",
        doi: isSpecial ? "10.1000/hydro.2025" : null,
        tags: isSpecial ? ["hydrology", "transformer-v2"] : ["general"],
        abstract: cryptoMod.encryptString(`Sensitive abstract #${i}`, "references.abstract"),
        localPdfPath: hasPdf
          ? cryptoMod.encryptString(`/local/pdfs/doc-${i}.pdf`, "references.localPdfPath")
          : null,
        zoteroDeleted: isTrashed,
        createdAt: new Date(baseTime + i * 10),
        updatedAt: new Date(baseTime + i * 10),
      });
    }

    // Link 5 references to the paper -> 60 unlinked
    for (let i = 0; i < 5; i += 1) {
      await webCaller.reference.link({ paperId: paper.id, referenceId: insertedIds[i]! });
    }

    // Editing ONLY localPdfPath on a Zotero-linked ref must NOT mark locallyModifiedAt
    const pdfOnlyUpdate = await webCaller.reference.upsert({
      id: "ref-020",
      localPdfPath: "/local/pdfs/attached-only.pdf",
    });
    expect(pdfOnlyUpdate.locallyModifiedAt).toBeNull();
    expect(pdfOnlyUpdate.localPdfPath).toBe("/local/pdfs/attached-only.pdf");

    // Editing Zotero-synced metadata on a Zotero-linked ref MUST set locallyModifiedAt
    const metadataUpdate = await webCaller.reference.upsert({
      id: "ref-021",
      title: "Locally Edited Zotero Study",
      tags: ["edited-locally"],
    });
    expect(metadataUpdate.locallyModifiedAt).toBeInstanceOf(Date);

    // Page 1 (default limit 50)
    const page1 = await webCaller.reference.listLibrary({});
    expect(page1.limit).toBe(50);
    expect(page1.items).toHaveLength(50);
    expect(page1.total).toBe(65);
    expect(page1.hasMore).toBe(true);
    expect(page1.facets).toEqual({
      all: 65,
      modified: 1, // ref-021
      trashed: 5, // 10..14
      local_only: 10, // 0..9
      has_pdf: 13, // 0,5,10,15,20(already had pdf -> still 13)
      unlinked: 60, // 65 - 5 linked
    });

    // Proof abstract is completely omitted from listLibrary payload & linkedPaperCount is accurate
    for (const item of page1.items) {
      expect("abstract" in item).toBe(false);
    }
    const allItems = [...page1.items, ...(await webCaller.reference.listLibrary({ offset: 50 })).items];
    expect(allItems.find((i) => i.id === "ref-000")?.linkedPaperCount).toBe(1);
    expect(allItems.find((i) => i.id === "ref-010")?.linkedPaperCount).toBe(0);

    // While reference.get DOES return decrypted abstract + linkedPapers
    const fullRef0 = await webCaller.reference.get({ id: "ref-000" });
    expect(fullRef0.abstract).toBe("Sensitive abstract #0");
    expect(fullRef0.localPdfPath).toBe("/local/pdfs/doc-0.pdf");
    expect(fullRef0.linkedPapers).toHaveLength(1);

    // Page 2
    const page2 = await webCaller.reference.listLibrary({ offset: 50 });
    expect(page2.items).toHaveLength(15);
    expect(page2.hasMore).toBe(false);
    const combinedIds = new Set([...page1.items, ...page2.items].map((i) => i.id));
    expect(combinedIds.size).toBe(65);

    // Facet filtering
    expect((await webCaller.reference.listLibrary({ facet: "modified" })).items.map((i) => i.id)).toEqual([
      "ref-021",
    ]);
    expect((await webCaller.reference.listLibrary({ facet: "trashed" })).items).toHaveLength(5);
    expect((await webCaller.reference.listLibrary({ facet: "local_only" })).items).toHaveLength(10);
    expect((await webCaller.reference.listLibrary({ facet: "has_pdf" })).items).toHaveLength(13);
    expect((await webCaller.reference.listLibrary({ facet: "unlinked", limit: 100 })).items).toHaveLength(60);

    // json_each search on authors (full name & last name), tags, venue, DOI
    expect((await webCaller.reference.listLibrary({ search: "Elena Vance" })).items.map((i) => i.id)).toEqual([
      "ref-000",
    ]);
    expect((await webCaller.reference.listLibrary({ search: "transformer-v2" })).items.map((i) => i.id)).toEqual([
      "ref-000",
    ]);
    expect((await webCaller.reference.listLibrary({ search: "10.1000/hydro.2025" })).items.map((i) => i.id)).toEqual([
      "ref-000",
    ]);
    expect((await webCaller.reference.listLibrary({ search: "Hydrology" })).items.map((i) => i.id)).toEqual([
      "ref-000",
    ]);
    expect((await webCaller.reference.listLibrary({ search: "edited-locally" })).items.map((i) => i.id)).toEqual([
      "ref-021",
    ]);
  });
});
