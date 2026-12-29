import { asc, desc, eq, sql } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";
import { parseArtifacts } from "@/lib/research/artifacts";
import {
  normalizeProposedRow,
  normalizeSotaColumns,
  normalizeSotaFields,
} from "@/lib/sota/columns";
import type { SotaColumn } from "@/lib/sota/defaults";
import { researchSlugSchema } from "@/server/api/routers/research";
import {
  buildWebSessionCheckQuery,
  parseIdleTimeoutSetting,
  requireVerifiedSessionToken,
  requireWebSession,
  resolveValidatedWebSession,
  type ValidatedWebSession,
} from "@/server/auth";
import { decryptJson, decryptString } from "@/server/crypto";
import { db } from "@/server/db";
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
import {
  buildZoteroBindingMetaQuery,
  parseBoundZoteroUserId,
} from "@/server/zotero/account-binding";

const LOCKED_LOGIN_PATH = "/login?locked=1";
const ABSTRACT_EXCERPT_MAX_LENGTH = 200;
const MAX_AUDIT_LOG_ROWS = 500;

const AAD = {
  researchAbstract: "researches.abstract",
  researchSourceDocUrl: "researches.sourceDocUrl",
  researchWorkspacePath: "researches.workspacePath",
  researchRepoPath: "researches.repoPath",
  researchArtifacts: "researches.artifacts",
  paperAbstract: "papers.abstract",
  paperDocUrl: "papers.docUrl",
  paperProposedRow: "papers.proposedRow",
  refLocalPdf: "references.localPdfPath",
  paperRefSotaFields: "paperReferences.sotaFields",
  paperRefRelevanceNotes: "paperReferences.relevanceNotes",
  noteTitle: "advisingNotes.title",
  noteAdvisor: "advisingNotes.advisor",
  noteSummary: "advisingNotes.summary",
  noteDecisions: "advisingNotes.decisions",
  actionTitle: "advisingActionItems.title",
} as const;

type ResearchStatus = typeof researches.$inferSelect.status;

function assertValidBatchSession(
  token: Awaited<ReturnType<typeof requireVerifiedSessionToken>>,
  authRows: ReadonlyArray<{ sessionVersion: number; idleTimeoutRaw: string | null }>,
): ValidatedWebSession {
  const session = resolveValidatedWebSession(token, authRows[0]);
  if (!session) redirect(LOCKED_LOGIN_PATH);
  return session;
}

function buildAbstractExcerpt(abstract: string): string {
  const collapsed = abstract.replace(/\s+/g, " ").trim();
  if (collapsed.length <= ABSTRACT_EXCERPT_MAX_LENGTH) return collapsed;
  return `${collapsed.slice(0, ABSTRACT_EXCERPT_MAX_LENGTH - 1).trimEnd()}…`;
}

function parseJsonBoolean(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    return JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

function decryptResearchRow(row: typeof researches.$inferSelect) {
  const abstract = decryptString(row.abstract, AAD.researchAbstract);
  const artifacts = parseArtifacts(decryptJson<unknown>(row.artifacts, AAD.researchArtifacts));
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    abstract,
    abstractExcerpt: buildAbstractExcerpt(abstract),
    keywords: row.keywords,
    status: row.status,
    isPrimaryFocus: row.isPrimaryFocus,
    sourceDocUrl: decryptString(row.sourceDocUrl, AAD.researchSourceDocUrl),
    workspacePath: decryptString(row.workspacePath, AAD.researchWorkspacePath),
    repoPath: decryptString(row.repoPath, AAD.researchRepoPath),
    zoteroCollectionKey: row.zoteroCollectionKey,
    zoteroCollectionName: row.zoteroCollectionName,
    artifacts,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function decryptPaperRow(row: typeof papers.$inferSelect) {
  return {
    id: row.id,
    researchId: row.researchId,
    title: row.title,
    type: row.type,
    status: row.status,
    abstract: decryptString(row.abstract, AAD.paperAbstract),
    keywords: row.keywords,
    docUrl: decryptString(row.docUrl, AAD.paperDocUrl),
    zoteroCollectionKey: row.zoteroCollectionKey,
    zoteroCollectionName: row.zoteroCollectionName,
    sotaColumns: normalizeSotaColumns(row.sotaColumns as SotaColumn[]),
    proposedRow: normalizeProposedRow(decryptJson<unknown>(row.proposedRow, AAD.paperProposedRow)),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function loadWorkspaceShell() {
  const token = await requireVerifiedSessionToken();
  const [authRows, researchRows] = await db.batch([
    buildWebSessionCheckQuery(token.userId),
    db
      .select({
        id: researches.id,
        slug: researches.slug,
        title: researches.title,
        isPrimaryFocus: researches.isPrimaryFocus,
        status: researches.status,
      })
      .from(researches)
      .orderBy(desc(researches.isPrimaryFocus), desc(researches.updatedAt), desc(researches.createdAt)),
  ]);

  const session = assertValidBatchSession(token, authRows);
  const activeResearches = researchRows.filter((row) => row.status === "active");

  return {
    session,
    initialResearches: activeResearches,
    initialTotalResearchCount: researchRows.length,
  };
}

export async function loadDashboardPageData() {
  const token = await requireVerifiedSessionToken();
  const [authRows, researchRows, overviewRows] = await db.batch([
    buildWebSessionCheckQuery(token.userId),
    db
      .select({
        research: researches,
        paperCount: sql<number>`CAST((SELECT COUNT(*) FROM "papers" WHERE "papers"."research_id" = "researches"."id") AS INTEGER)`,
        openActionCount: sql<number>`CAST((SELECT COUNT(*) FROM "advising_action_items" WHERE "advising_action_items"."research_id" = "researches"."id" AND "advising_action_items"."status" != 'done') AS INTEGER)`,
      })
      .from(researches)
      .orderBy(desc(researches.isPrimaryFocus), desc(researches.updatedAt), desc(researches.createdAt)),
    db
      .select({
        onboardingDismissedRaw: sql<string | null>`(SELECT ${appSettings.value} FROM ${appSettings} WHERE ${appSettings.key} = 'onboardingDismissed' LIMIT 1)`,
        activeTokenCount: sql<number>`CAST((SELECT COUNT(*) FROM ${apiTokens} WHERE ${apiTokens.userId} = ${token.userId} AND ${apiTokens.revokedAt} IS NULL) AS INTEGER)`,
        usedActiveTokenCount: sql<number>`CAST((SELECT COUNT(*) FROM ${apiTokens} WHERE ${apiTokens.userId} = ${token.userId} AND ${apiTokens.revokedAt} IS NULL AND ${apiTokens.lastUsedAt} IS NOT NULL) AS INTEGER)`,
        zoteroConnectionCount: sql<number>`CAST((SELECT COUNT(*) FROM ${zoteroConnections} WHERE ${zoteroConnections.userId} = ${token.userId}) AS INTEGER)`,
      })
      .from(sql`(SELECT 1) AS _dual`),
  ]);

  assertValidBatchSession(token, authRows);

  const statusCounts: Record<ResearchStatus | "all", number> = {
    active: 0,
    deferred: 0,
    completed: 0,
    archived: 0,
    all: researchRows.length,
  };
  for (const { research } of researchRows) {
    statusCounts[research.status] += 1;
  }

  const items = researchRows.map(({ research, paperCount, openActionCount }) => {
    const decrypted = decryptResearchRow(research);
    return {
      id: decrypted.id,
      slug: decrypted.slug,
      title: decrypted.title,
      status: decrypted.status,
      isPrimaryFocus: decrypted.isPrimaryFocus,
      keywords: decrypted.keywords,
      abstractExcerpt: decrypted.abstractExcerpt,
      sourceDocUrl: decrypted.sourceDocUrl,
      workspacePath: decrypted.workspacePath,
      repoPath: decrypted.repoPath,
      zoteroCollectionKey: decrypted.zoteroCollectionKey,
      zoteroCollectionName: decrypted.zoteroCollectionName,
      artifactCount: decrypted.artifacts.length,
      paperCount: Number(paperCount),
      openActionCount: Number(openActionCount),
      createdAt: decrypted.createdAt,
      updatedAt: decrypted.updatedAt,
    };
  });

  const overviewRow = overviewRows[0];
  return {
    items,
    statusCounts,
    overview: {
      onboardingDismissed: parseJsonBoolean(overviewRow?.onboardingDismissedRaw),
      researchCount: researchRows.length,
      zoteroConnected: Number(overviewRow?.zoteroConnectionCount ?? 0) > 0,
      activeTokenCount: Number(overviewRow?.activeTokenCount ?? 0),
      anyTokenUsed: Number(overviewRow?.usedActiveTokenCount ?? 0) > 0,
    },
  };
}

export async function loadLibraryPageData(limit: number) {
  const token = await requireVerifiedSessionToken();
  const [authRows, countsRows, rows, zoteroRows] = await db.batch([
    buildWebSessionCheckQuery(token.userId),
    db
      .select({
        all: sql<number>`COUNT(*)`,
        modified: sql<number>`COALESCE(SUM(CASE WHEN ${references.locallyModifiedAt} IS NOT NULL THEN 1 ELSE 0 END), 0)`,
        trashed: sql<number>`COALESCE(SUM(CASE WHEN ${references.zoteroDeleted} = 1 THEN 1 ELSE 0 END), 0)`,
        local_only: sql<number>`COALESCE(SUM(CASE WHEN ${references.zoteroKey} IS NULL THEN 1 ELSE 0 END), 0)`,
        has_pdf: sql<number>`COALESCE(SUM(CASE WHEN ${references.localPdfPath} IS NOT NULL THEN 1 ELSE 0 END), 0)`,
        unlinked: sql<number>`COALESCE(SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM "paper_references" WHERE "paper_references"."reference_id" = "references"."id") THEN 1 ELSE 0 END), 0)`,
      })
      .from(references),
    db
      .select({
        id: references.id,
        zoteroKey: references.zoteroKey,
        zoteroUrl: references.zoteroUrl,
        zoteroVersion: references.zoteroVersion,
        zoteroCollectionKeys: references.zoteroCollectionKeys,
        itemType: references.itemType,
        title: references.title,
        authors: references.authors,
        year: references.year,
        venue: references.venue,
        volume: references.volume,
        issue: references.issue,
        pages: references.pages,
        doi: references.doi,
        url: references.url,
        tags: references.tags,
        localPdfPath: references.localPdfPath,
        locallyModifiedAt: references.locallyModifiedAt,
        zoteroDeleted: references.zoteroDeleted,
        lastSyncedAt: references.lastSyncedAt,
        createdAt: references.createdAt,
        updatedAt: references.updatedAt,
        linkedPaperCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."reference_id" = "references"."id")`,
      })
      .from(references)
      .orderBy(desc(references.updatedAt), asc(references.id))
      .limit(limit),
    db
      .select({ userId: zoteroConnections.userId })
      .from(zoteroConnections)
      .where(eq(zoteroConnections.userId, token.userId))
      .limit(1),
  ]);

  assertValidBatchSession(token, authRows);

  const countsRow = countsRows[0];
  const facets = {
    all: Number(countsRow?.all ?? 0),
    modified: Number(countsRow?.modified ?? 0),
    trashed: Number(countsRow?.trashed ?? 0),
    local_only: Number(countsRow?.local_only ?? 0),
    has_pdf: Number(countsRow?.has_pdf ?? 0),
    unlinked: Number(countsRow?.unlinked ?? 0),
  };

  const items = rows.map((row) => ({
    ...row,
    localPdfPath: decryptString(row.localPdfPath, AAD.refLocalPdf),
    linkedPaperCount: Number(row.linkedPaperCount),
  }));

  const total = facets.all;
  return {
    initialData: {
      items,
      total,
      limit,
      offset: 0,
      hasMore: items.length < total,
      facets,
    },
    zoteroConnected: zoteroRows.length > 0,
  };
}

export async function loadSettingsPageData() {
  const token = await requireVerifiedSessionToken();
  const [authRows, overviewRows, tokenRows, auditLogRows, zoteroConnRows, zoteroMetaRows] =
    await db.batch([
      buildWebSessionCheckQuery(token.userId),
      db
        .select({
          passwordChangedAt: users.passwordChangedAt,
          idleTimeoutRaw: sql<string | null>`(SELECT ${appSettings.value} FROM ${appSettings} WHERE ${appSettings.key} = 'idleTimeoutMinutes' LIMIT 1)`,
          onboardingDismissedRaw: sql<string | null>`(SELECT ${appSettings.value} FROM ${appSettings} WHERE ${appSettings.key} = 'onboardingDismissed' LIMIT 1)`,
          activeTokenCount: sql<number>`CAST((SELECT COUNT(*) FROM ${apiTokens} WHERE ${apiTokens.userId} = ${token.userId} AND ${apiTokens.revokedAt} IS NULL) AS INTEGER)`,
          usedActiveTokenCount: sql<number>`CAST((SELECT COUNT(*) FROM ${apiTokens} WHERE ${apiTokens.userId} = ${token.userId} AND ${apiTokens.revokedAt} IS NULL AND ${apiTokens.lastUsedAt} IS NOT NULL) AS INTEGER)`,
          zoteroConnectionCount: sql<number>`CAST((SELECT COUNT(*) FROM ${zoteroConnections} WHERE ${zoteroConnections.userId} = ${token.userId}) AS INTEGER)`,
          researchCount: sql<number>`CAST((SELECT COUNT(*) FROM ${researches}) AS INTEGER)`,
        })
        .from(users)
        .where(eq(users.id, token.userId))
        .limit(1),
      db
        .select({
          id: apiTokens.id,
          label: apiTokens.label,
          tokenPrefix: apiTokens.tokenPrefix,
          lastUsedAt: apiTokens.lastUsedAt,
          revokedAt: apiTokens.revokedAt,
          createdAt: apiTokens.createdAt,
        })
        .from(apiTokens)
        .where(eq(apiTokens.userId, token.userId))
        .orderBy(desc(apiTokens.createdAt)),
      db
        .select({
          id: accessLogs.id,
          userId: accessLogs.userId,
          actorType: accessLogs.actorType,
          tokenPrefix: accessLogs.tokenPrefix,
          action: accessLogs.action,
          target: accessLogs.target,
          createdAt: accessLogs.createdAt,
        })
        .from(accessLogs)
        .orderBy(desc(accessLogs.createdAt), sql`rowid DESC`)
        .limit(MAX_AUDIT_LOG_ROWS),
      db
        .select({
          authMethod: zoteroConnections.authMethod,
          zoteroUserId: zoteroConnections.zoteroUserId,
          zoteroUsername: zoteroConnections.zoteroUsername,
          keyLast4: zoteroConnections.keyLast4,
          lastVerifiedAt: zoteroConnections.lastVerifiedAt,
          updatedAt: zoteroConnections.updatedAt,
        })
        .from(zoteroConnections)
        .where(eq(zoteroConnections.userId, token.userId))
        .limit(1),
      buildZoteroBindingMetaQuery(db),
    ]);

  assertValidBatchSession(token, authRows);

  const overviewRow = overviewRows[0];
  const connection = zoteroConnRows[0] ?? null;
  const meta = zoteroMetaRows[0];

  return {
    initialOverview: {
      passwordChangedAt: overviewRow?.passwordChangedAt ?? null,
      idleTimeoutMinutes: parseIdleTimeoutSetting(overviewRow?.idleTimeoutRaw),
      onboardingDismissed: parseJsonBoolean(overviewRow?.onboardingDismissedRaw),
      activeTokenCount: Number(overviewRow?.activeTokenCount ?? 0),
      zoteroConnected: Number(overviewRow?.zoteroConnectionCount ?? 0) > 0,
      researchCount: Number(overviewRow?.researchCount ?? 0),
      anyTokenUsed: Number(overviewRow?.usedActiveTokenCount ?? 0) > 0,
    },
    initialTokens: tokenRows,
    initialAuditLogs: auditLogRows,
    initialZoteroStatus: {
      connected: connection !== null,
      authMethod: connection?.authMethod ?? null,
      zoteroUserId: connection?.zoteroUserId ?? null,
      zoteroUsername: connection?.zoteroUsername ?? null,
      keyLast4: connection?.keyLast4 ?? null,
      lastVerifiedAt: connection?.lastVerifiedAt ?? null,
      updatedAt: connection?.updatedAt ?? null,
      boundZoteroUserId: parseBoundZoteroUserId(meta?.boundRaw),
      hasLinkedRecords: Number(meta?.hasLinkedRecords ?? 0) === 1,
    },
  };
}

export async function loadResearchWorkspacePageData(slug: string) {
  const parsedSlug = researchSlugSchema.safeParse(slug);
  if (!parsedSlug.success) {
    await requireWebSession();
    notFound();
  }
  const normalizedSlug = parsedSlug.data;
  const token = await requireVerifiedSessionToken();
  const researchIdBySlug = sql`(SELECT "researches"."id" FROM "researches" WHERE "researches"."slug" = ${normalizedSlug} LIMIT 1)`;

  const [authRows, researchRows, paperRows, noteRows, actionRows, zoteroRows] = await db.batch([
    buildWebSessionCheckQuery(token.userId),
    db.select().from(researches).where(eq(researches.slug, normalizedSlug)).limit(1),
    db
      .select({
        paper: papers,
        refCount: sql<number>`COUNT(${paperReferences.id})`,
        sotaCount: sql<number>`COALESCE(SUM(CASE WHEN ${paperReferences.inSotaTable} = 1 THEN 1 ELSE 0 END), 0)`,
      })
      .from(papers)
      .leftJoin(paperReferences, eq(paperReferences.paperId, papers.id))
      .where(sql`${papers.researchId} = ${researchIdBySlug}`)
      .groupBy(papers.id)
      .orderBy(desc(papers.createdAt), asc(papers.id)),
    db
      .select()
      .from(advisingNotes)
      .where(sql`${advisingNotes.researchId} = ${researchIdBySlug}`)
      .orderBy(desc(advisingNotes.sessionDate), desc(advisingNotes.createdAt)),
    db
      .select()
      .from(advisingActionItems)
      .where(sql`${advisingActionItems.researchId} = ${researchIdBySlug}`)
      .orderBy(
        sql`CASE WHEN ${advisingActionItems.status} = 'done' THEN 1 ELSE 0 END ASC`,
        sql`CASE WHEN ${advisingActionItems.dueDate} IS NULL THEN 1 ELSE 0 END ASC`,
        asc(advisingActionItems.dueDate),
        desc(advisingActionItems.createdAt),
      ),
    db
      .select({ userId: zoteroConnections.userId })
      .from(zoteroConnections)
      .where(eq(zoteroConnections.userId, token.userId))
      .limit(1),
  ]);

  assertValidBatchSession(token, authRows);

  const researchRow = researchRows[0];
  if (!researchRow) {
    notFound();
  }

  const decryptedResearch = decryptResearchRow(researchRow);
  const initialPaperItems = paperRows.map(({ paper, refCount, sotaCount }) => ({
    ...decryptPaperRow(paper),
    refCount: Number(refCount),
    sotaCount: Number(sotaCount),
  }));
  const paperTitleById = new Map(initialPaperItems.map((paper) => [paper.id, paper.title]));

  const decryptedActionById = actionRows.map((action) => ({
    id: action.id,
    advisingNoteId: action.advisingNoteId,
    researchId: action.researchId,
    title: decryptString(action.title, AAD.actionTitle),
    status: action.status,
    dueDate: action.dueDate,
    completedAt: action.completedAt,
    createdVia: action.createdVia,
    actorLabel: action.actorLabel,
    createdAt: action.createdAt,
    updatedAt: action.updatedAt,
  }));

  const actionCounts = { open: 0, inProgress: 0, done: 0, openTotal: 0 };
  const actionsByNoteId = new Map<string, typeof decryptedActionById>();
  for (const action of decryptedActionById) {
    if (action.status === "open") actionCounts.open += 1;
    else if (action.status === "in_progress") actionCounts.inProgress += 1;
    else if (action.status === "done") actionCounts.done += 1;

    if (action.advisingNoteId) {
      const list = actionsByNoteId.get(action.advisingNoteId) ?? [];
      list.push(action);
      actionsByNoteId.set(action.advisingNoteId, list);
    }
  }
  actionCounts.openTotal = actionCounts.open + actionCounts.inProgress;

  for (const list of actionsByNoteId.values()) {
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  const notesById = new Map<string, { id: string; sessionDate: string; title: string }>();
  const notes = noteRows.map((row) => {
    const title = decryptString(row.title, AAD.noteTitle);
    notesById.set(row.id, { id: row.id, sessionDate: row.sessionDate, title });
    return {
      id: row.id,
      researchId: row.researchId,
      paperId: row.paperId,
      sessionDate: row.sessionDate,
      title,
      advisor: decryptString(row.advisor, AAD.noteAdvisor),
      summary: decryptString(row.summary, AAD.noteSummary),
      decisions: decryptJson<string[]>(row.decisions, AAD.noteDecisions) ?? [],
      createdVia: row.createdVia,
      actorLabel: row.actorLabel,
      clientRequestId: row.clientRequestId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      paperTitle: row.paperId ? (paperTitleById.get(row.paperId) ?? null) : null,
      actionItems: actionsByNoteId.get(row.id) ?? [],
    };
  });

  const actions = decryptedActionById.map((action) => ({
    ...action,
    note: action.advisingNoteId ? (notesById.get(action.advisingNoteId) ?? null) : null,
  }));

  const paperSummaries = initialPaperItems.map((paper) => ({
    id: paper.id,
    title: paper.title,
    type: paper.type,
    status: paper.status,
    docUrl: paper.docUrl,
    refCount: paper.refCount,
    sotaCount: paper.sotaCount,
  }));

  return {
    research: {
      ...decryptedResearch,
      artifactCount: decryptedResearch.artifacts.length,
      paperCount: initialPaperItems.length,
      openActionCount: actionCounts.openTotal,
    },
    paperSummaries,
    initialPaperItems,
    notes,
    actions,
    actionCounts,
    zoteroConnected: zoteroRows.length > 0,
  };
}

export async function loadPaperWorkspacePageData(slug: string, paperId: string) {
  if (!paperId.trim()) {
    await requireWebSession();
    notFound();
  }
  const token = await requireVerifiedSessionToken();
  const [authRows, paperRows, paperRefRows, zoteroRows] = await db.batch([
    buildWebSessionCheckQuery(token.userId),
    db
      .select({
        paper: papers,
        researchId: researches.id,
        researchSlug: researches.slug,
        researchTitle: researches.title,
        researchZoteroCollectionKey: researches.zoteroCollectionKey,
        researchZoteroCollectionName: researches.zoteroCollectionName,
        refCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."paper_id" = "papers"."id")`,
        sotaCount: sql<number>`(SELECT COUNT(*) FROM "paper_references" WHERE "paper_references"."paper_id" = "papers"."id" AND "paper_references"."in_sota_table" = 1)`,
      })
      .from(papers)
      .innerJoin(researches, eq(papers.researchId, researches.id))
      .where(eq(papers.id, paperId))
      .limit(1),
    db
      .select({
        paperRef: paperReferences,
        reference: {
          id: references.id,
          zoteroKey: references.zoteroKey,
          zoteroUrl: references.zoteroUrl,
          zoteroVersion: references.zoteroVersion,
          zoteroCollectionKeys: references.zoteroCollectionKeys,
          itemType: references.itemType,
          title: references.title,
          authors: references.authors,
          year: references.year,
          venue: references.venue,
          volume: references.volume,
          issue: references.issue,
          pages: references.pages,
          doi: references.doi,
          url: references.url,
          tags: references.tags,
          localPdfPath: references.localPdfPath,
          locallyModifiedAt: references.locallyModifiedAt,
          zoteroDeleted: references.zoteroDeleted,
          lastSyncedAt: references.lastSyncedAt,
          createdAt: references.createdAt,
          updatedAt: references.updatedAt,
        },
      })
      .from(paperReferences)
      .innerJoin(references, eq(paperReferences.referenceId, references.id))
      .where(eq(paperReferences.paperId, paperId))
      .orderBy(asc(paperReferences.sotaOrder), asc(paperReferences.createdAt), asc(paperReferences.id)),
    db
      .select({ userId: zoteroConnections.userId })
      .from(zoteroConnections)
      .where(eq(zoteroConnections.userId, token.userId))
      .limit(1),
  ]);

  assertValidBatchSession(token, authRows);

  const row = paperRows[0];
  if (!row || row.researchSlug !== slug) {
    notFound();
  }

  const decrypted = decryptPaperRow(row.paper);
  const hasOverride = decrypted.zoteroCollectionKey !== null;
  const zoteroCollectionSource = hasOverride
    ? ("override" as const)
    : row.researchZoteroCollectionKey !== null
      ? ("inherited" as const)
      : ("none" as const);

  const paper = {
    ...decrypted,
    refCount: Number(row.refCount),
    sotaCount: Number(row.sotaCount),
    effectiveZoteroCollectionKey: decrypted.zoteroCollectionKey ?? row.researchZoteroCollectionKey,
    effectiveZoteroCollectionName: hasOverride
      ? decrypted.zoteroCollectionName
      : row.researchZoteroCollectionName,
    zoteroCollectionSource,
    research: {
      id: row.researchId,
      slug: row.researchSlug,
      title: row.researchTitle,
      zoteroCollectionKey: row.researchZoteroCollectionKey,
      zoteroCollectionName: row.researchZoteroCollectionName,
    },
  };

  const paperRefs = paperRefRows.map(({ paperRef, reference }) => ({
    id: paperRef.id,
    paperId: paperRef.paperId,
    referenceId: paperRef.referenceId,
    inSotaTable: paperRef.inSotaTable,
    sotaOrder: paperRef.sotaOrder,
    sotaFields: normalizeSotaFields(decryptJson<unknown>(paperRef.sotaFields, AAD.paperRefSotaFields)),
    readStatus: paperRef.readStatus,
    verificationStatus: paperRef.verificationStatus,
    citedInSections: paperRef.citedInSections,
    relevanceNotes: decryptString(paperRef.relevanceNotes, AAD.paperRefRelevanceNotes),
    createdAt: paperRef.createdAt,
    updatedAt: paperRef.updatedAt,
    reference: {
      ...reference,
      localPdfPath: decryptString(reference.localPdfPath, AAD.refLocalPdf),
    },
  }));

  return {
    paper,
    paperRefs,
    zoteroConnected: zoteroRows.length > 0,
  };
}
