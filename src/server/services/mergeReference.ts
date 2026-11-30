import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import { writeAuditLog } from "@/server/audit";
import { decryptJson, decryptString, encryptJson, encryptString } from "@/server/crypto";
import type { db as rootDb } from "@/server/db";
import { paperReferences, papers, references } from "@/server/db/schema";
import { dedupeStrings } from "@/server/zotero/venue-map";

const REF_ABSTRACT_AAD = "references.abstract";
const REF_LOCAL_PDF_AAD = "references.localPdfPath";
const PAPER_REF_SOTA_AAD = "paperReferences.sotaFields";
const PAPER_REF_RELEVANCE_AAD = "paperReferences.relevanceNotes";

export type MergeGuardTier = "direct" | "confirm_both_active";
export type ReadStatus = "unread" | "reading" | "read";
export type VerificationStatus = "unverified" | "verified";

const READ_STATUS_RANK: Readonly<Record<ReadStatus, number>> = {
  unread: 0,
  reading: 1,
  read: 2,
};

const VERIFICATION_STATUS_RANK: Readonly<Record<VerificationStatus, number>> = {
  unverified: 0,
  verified: 1,
};

type ReferenceRow = typeof references.$inferSelect;
type PaperReferenceRow = typeof paperReferences.$inferSelect;

export type MergePreviewSide = {
  id: string;
  title: string;
  authors: ReferenceRow["authors"];
  year: number | null;
  venue: string | null;
  doi: string | null;
  zoteroKey: string | null;
  zoteroDeleted: boolean;
  tags: string[];
  zoteroCollectionKeys: string[];
  hasLocalPdf: boolean;
  linkedPaperCount: number;
  updatedAt: Date;
};

export type MergePaperDiff = {
  paperId: string;
  paperTitle: string;
  action: "move" | "combine";
  inSotaTable: boolean;
  sotaOrder: number;
  readStatus: ReadStatus;
  verificationStatus: VerificationStatus;
  citedInSections: string[];
};

export type MergePreviewResult = {
  keep: MergePreviewSide;
  duplicate: MergePreviewSide;
  guardTier: MergeGuardTier;
  expectedGuardTier: MergeGuardTier;
  expectedKeepUpdatedAt: Date;
  expectedDuplicateUpdatedAt: Date;
  transfersZoteroIdentity: boolean;
  mergedSummary: {
    tags: string[];
    zoteroCollectionKeys: string[];
    localPdfPreserved: boolean;
    resultingZoteroKey: string | null;
    papersMoved: number;
    papersCombined: number;
    totalLinkedPapersAfter: number;
  };
  paperDiffs: MergePaperDiff[];
};

export type MergeReferencesInput = {
  keepId: string;
  duplicateId: string;
  expectedKeepUpdatedAt: Date | number | string;
  expectedDuplicateUpdatedAt: Date | number | string;
  expectedGuardTier: MergeGuardTier;
  confirmActiveZoteroDuplicate?: boolean;
};

export type MergeReferencesResult = {
  keepId: string;
  deletedDuplicateId: string;
  guardTier: MergeGuardTier;
  transferredZoteroIdentity: boolean;
  resultingZoteroKey: string | null;
  papersMoved: number;
  papersCombined: number;
};

export type MergeActor =
  | { type: "web_session"; userId: string }
  | { type: "api_token"; userId: string; tokenPrefix: string };

export function computeMergeGuardTier(
  keep: Pick<ReferenceRow, "zoteroKey" | "zoteroDeleted">,
  duplicate: Pick<ReferenceRow, "zoteroKey" | "zoteroDeleted">,
): MergeGuardTier {
  const keepActive = Boolean(keep.zoteroKey && !keep.zoteroDeleted);
  const dupActive = Boolean(duplicate.zoteroKey && !duplicate.zoteroDeleted);
  return keepActive && dupActive ? "confirm_both_active" : "direct";
}

export function shouldTransferZoteroIdentity(
  keep: Pick<ReferenceRow, "zoteroKey">,
  duplicate: Pick<ReferenceRow, "zoteroKey" | "zoteroDeleted">,
): boolean {
  return keep.zoteroKey === null && duplicate.zoteroKey !== null && !duplicate.zoteroDeleted;
}

function higherReadStatus(a: ReadStatus, b: ReadStatus): ReadStatus {
  return READ_STATUS_RANK[a] >= READ_STATUS_RANK[b] ? a : b;
}

function higherVerificationStatus(a: VerificationStatus, b: VerificationStatus): VerificationStatus {
  return VERIFICATION_STATUS_RANK[a] >= VERIFICATION_STATUS_RANK[b] ? a : b;
}

function pickNonZeroSotaOrder(keepOrder: number, dupOrder: number): number {
  if (keepOrder > 0) return keepOrder;
  if (dupOrder > 0) return dupOrder;
  return 0;
}

function mergeSotaFields(
  keepEncrypted: string | null,
  dupEncrypted: string | null,
): string | null {
  if (keepEncrypted === null && dupEncrypted === null) return null;
  const keepFields = decryptJson<Record<string, string>>(keepEncrypted, PAPER_REF_SOTA_AAD) ?? {};
  const dupFields = decryptJson<Record<string, string>>(dupEncrypted, PAPER_REF_SOTA_AAD) ?? {};
  const merged: Record<string, string> = { ...keepFields };
  for (const [key, value] of Object.entries(dupFields)) {
    const existingValue = merged[key];
    if ((!existingValue || existingValue.trim().length === 0) && value.trim().length > 0) {
      merged[key] = value;
    }
  }
  return encryptJson(merged, PAPER_REF_SOTA_AAD);
}

function mergeRelevanceNotes(keepEncrypted: string, dupEncrypted: string): string {
  const keepText = decryptString(keepEncrypted, PAPER_REF_RELEVANCE_AAD).trim();
  const dupText = decryptString(dupEncrypted, PAPER_REF_RELEVANCE_AAD).trim();
  if (!dupText) return encryptString(keepText, PAPER_REF_RELEVANCE_AAD);
  if (!keepText) return encryptString(dupText, PAPER_REF_RELEVANCE_AAD);
  if (keepText === dupText || keepText.includes(dupText)) {
    return encryptString(keepText, PAPER_REF_RELEVANCE_AAD);
  }
  return encryptString(`${keepText}\n\n${dupText}`, PAPER_REF_RELEVANCE_AAD);
}

function toTimestampMs(value: Date | number | string): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

function assertDistinctIds(keepId: string, duplicateId: string): void {
  if (keepId === duplicateId) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Cannot merge a reference with itself.",
    });
  }
}

function buildPreviewSide(row: ReferenceRow, linkedPaperCount: number): MergePreviewSide {
  const localPdf = decryptString(row.localPdfPath, REF_LOCAL_PDF_AAD);
  return {
    id: row.id,
    title: row.title,
    authors: row.authors,
    year: row.year,
    venue: row.venue,
    doi: row.doi,
    zoteroKey: row.zoteroKey,
    zoteroDeleted: row.zoteroDeleted,
    tags: row.tags,
    zoteroCollectionKeys: row.zoteroCollectionKeys,
    hasLocalPdf: Boolean(localPdf && localPdf.trim().length > 0),
    linkedPaperCount,
    updatedAt: row.updatedAt,
  };
}

export async function previewMerge(
  db: typeof rootDb,
  input: { keepId: string; duplicateId: string },
): Promise<MergePreviewResult> {
  assertDistinctIds(input.keepId, input.duplicateId);

  const foundRefs = await db
    .select()
    .from(references)
    .where(inArray(references.id, [input.keepId, input.duplicateId]));
  const keep = foundRefs.find((row) => row.id === input.keepId);
  const duplicate = foundRefs.find((row) => row.id === input.duplicateId);

  if (!keep || !duplicate) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message: !keep ? "Keep reference was not found." : "Duplicate reference was not found.",
    });
  }

  const allLinks = await db
    .select()
    .from(paperReferences)
    .where(inArray(paperReferences.referenceId, [keep.id, duplicate.id]));

  const keepLinks = allLinks.filter((row) => row.referenceId === keep.id);
  const dupLinks = allLinks.filter((row) => row.referenceId === duplicate.id);
  const keepByPaper = new Map<string, PaperReferenceRow>(keepLinks.map((row) => [row.paperId, row]));

  const paperIds = dedupeStrings(allLinks.map((row) => row.paperId));
  const paperRows =
    paperIds.length > 0
      ? await db
          .select({ id: papers.id, title: papers.title })
          .from(papers)
          .where(inArray(papers.id, paperIds))
      : [];
  const paperTitleMap = new Map(paperRows.map((row) => [row.id, row.title]));

  const paperDiffs: MergePaperDiff[] = [];
  let papersMoved = 0;
  let papersCombined = 0;

  for (const dupLink of dupLinks) {
    const keepLink = keepByPaper.get(dupLink.paperId);
    const paperTitle = paperTitleMap.get(dupLink.paperId) ?? dupLink.paperId;
    if (keepLink) {
      papersCombined += 1;
      paperDiffs.push({
        paperId: dupLink.paperId,
        paperTitle,
        action: "combine",
        inSotaTable: keepLink.inSotaTable || dupLink.inSotaTable,
        sotaOrder: pickNonZeroSotaOrder(keepLink.sotaOrder, dupLink.sotaOrder),
        readStatus: higherReadStatus(keepLink.readStatus, dupLink.readStatus),
        verificationStatus: higherVerificationStatus(
          keepLink.verificationStatus,
          dupLink.verificationStatus,
        ),
        citedInSections: dedupeStrings([...keepLink.citedInSections, ...dupLink.citedInSections]),
      });
    } else {
      papersMoved += 1;
      paperDiffs.push({
        paperId: dupLink.paperId,
        paperTitle,
        action: "move",
        inSotaTable: dupLink.inSotaTable,
        sotaOrder: dupLink.sotaOrder,
        readStatus: dupLink.readStatus,
        verificationStatus: dupLink.verificationStatus,
        citedInSections: dupLink.citedInSections,
      });
    }
  }

  const guardTier = computeMergeGuardTier(keep, duplicate);
  const transfersZoteroIdentity = shouldTransferZoteroIdentity(keep, duplicate);
  const keepSide = buildPreviewSide(keep, keepLinks.length);
  const dupSide = buildPreviewSide(duplicate, dupLinks.length);

  return {
    keep: keepSide,
    duplicate: dupSide,
    guardTier,
    expectedGuardTier: guardTier,
    expectedKeepUpdatedAt: keep.updatedAt,
    expectedDuplicateUpdatedAt: duplicate.updatedAt,
    transfersZoteroIdentity,
    mergedSummary: {
      tags: dedupeStrings([...keep.tags, ...duplicate.tags]),
      zoteroCollectionKeys: dedupeStrings([
        ...keep.zoteroCollectionKeys,
        ...duplicate.zoteroCollectionKeys,
      ]),
      localPdfPreserved: keepSide.hasLocalPdf || dupSide.hasLocalPdf,
      resultingZoteroKey: transfersZoteroIdentity ? duplicate.zoteroKey : keep.zoteroKey,
      papersMoved,
      papersCombined,
      totalLinkedPapersAfter: keepLinks.length + papersMoved,
    },
    paperDiffs,
  };
}

export async function mergeReferences(
  db: typeof rootDb,
  input: MergeReferencesInput,
  actor?: MergeActor,
): Promise<MergeReferencesResult> {
  assertDistinctIds(input.keepId, input.duplicateId);
  const expectedKeepMs = toTimestampMs(input.expectedKeepUpdatedAt);
  const expectedDupMs = toTimestampMs(input.expectedDuplicateUpdatedAt);

  return db.transaction(
    async (tx) => {
      const foundRefs = await tx
        .select()
        .from(references)
        .where(inArray(references.id, [input.keepId, input.duplicateId]));
      const keep = foundRefs.find((row) => row.id === input.keepId);
      const duplicate = foundRefs.find((row) => row.id === input.duplicateId);

      if (!keep || !duplicate) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: !keep ? "Keep reference was not found." : "Duplicate reference was not found.",
        });
      }

      const currentGuardTier = computeMergeGuardTier(keep, duplicate);
      const isStale =
        keep.updatedAt.getTime() !== expectedKeepMs ||
        duplicate.updatedAt.getTime() !== expectedDupMs ||
        currentGuardTier !== input.expectedGuardTier;

      if (isStale) {
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Merge preview is stale because one of the references changed. Please review the updated preview.",
        });
      }

      if (currentGuardTier === "confirm_both_active" && input.confirmActiveZoteroDuplicate !== true) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "Both references are active in Zotero. Confirm that you already merged or trashed the duplicate in Zotero.",
        });
      }

      const allLinks = await tx
        .select()
        .from(paperReferences)
        .where(inArray(paperReferences.referenceId, [keep.id, duplicate.id]));

      const keepByPaper = new Map<string, PaperReferenceRow>(
        allLinks.filter((row) => row.referenceId === keep.id).map((row) => [row.paperId, row]),
      );
      const dupLinks = allLinks.filter((row) => row.referenceId === duplicate.id);

      let papersMoved = 0;
      let papersCombined = 0;
      const nowDate = new Date();

      for (const dupLink of dupLinks) {
        const keepLink = keepByPaper.get(dupLink.paperId);
        if (keepLink) {
          papersCombined += 1;
          await tx
            .update(paperReferences)
            .set({
              inSotaTable: keepLink.inSotaTable || dupLink.inSotaTable,
              sotaOrder: pickNonZeroSotaOrder(keepLink.sotaOrder, dupLink.sotaOrder),
              sotaFields: mergeSotaFields(keepLink.sotaFields, dupLink.sotaFields),
              readStatus: higherReadStatus(keepLink.readStatus, dupLink.readStatus),
              verificationStatus: higherVerificationStatus(
                keepLink.verificationStatus,
                dupLink.verificationStatus,
              ),
              citedInSections: dedupeStrings([
                ...keepLink.citedInSections,
                ...dupLink.citedInSections,
              ]),
              relevanceNotes: mergeRelevanceNotes(keepLink.relevanceNotes, dupLink.relevanceNotes),
              updatedAt: nowDate,
            })
            .where(eq(paperReferences.id, keepLink.id));

          await tx.delete(paperReferences).where(eq(paperReferences.id, dupLink.id));
        } else {
          papersMoved += 1;
          await tx
            .update(paperReferences)
            .set({
              referenceId: keep.id,
              updatedAt: nowDate,
            })
            .where(eq(paperReferences.id, dupLink.id));
        }
      }

      const transfersZoteroIdentity = shouldTransferZoteroIdentity(keep, duplicate);
      const keepLocalPdf = decryptString(keep.localPdfPath, REF_LOCAL_PDF_AAD);
      const dupLocalPdf = decryptString(duplicate.localPdfPath, REF_LOCAL_PDF_AAD);
      const mergedLocalPdf =
        keepLocalPdf && keepLocalPdf.trim().length > 0
          ? keep.localPdfPath
          : dupLocalPdf && dupLocalPdf.trim().length > 0
            ? encryptString(dupLocalPdf, REF_LOCAL_PDF_AAD)
            : null;

      const keepAbstract = decryptString(keep.abstract, REF_ABSTRACT_AAD);
      const dupAbstract = decryptString(duplicate.abstract, REF_ABSTRACT_AAD);
      const mergedAbstract =
        keepAbstract && keepAbstract.trim().length > 0
          ? keep.abstract
          : dupAbstract && dupAbstract.trim().length > 0
            ? encryptString(dupAbstract, REF_ABSTRACT_AAD)
            : null;

      const mergedTags = dedupeStrings([...keep.tags, ...duplicate.tags]);
      const mergedCollections = dedupeStrings([
        ...keep.zoteroCollectionKeys,
        ...duplicate.zoteroCollectionKeys,
      ]);

      // Delete duplicate BEFORE writing transferred zoteroKey onto keep so UNIQUE(zotero_key) never collides.
      await tx.delete(references).where(eq(references.id, duplicate.id));

      const resultingZoteroKey = transfersZoteroIdentity ? duplicate.zoteroKey : keep.zoteroKey;

      await tx
        .update(references)
        .set({
          zoteroKey: resultingZoteroKey,
          zoteroUrl: transfersZoteroIdentity ? duplicate.zoteroUrl : keep.zoteroUrl,
          zoteroVersion: transfersZoteroIdentity ? duplicate.zoteroVersion : keep.zoteroVersion,
          zoteroDeleted: transfersZoteroIdentity ? false : keep.zoteroDeleted,
          lastSyncedAt: transfersZoteroIdentity ? duplicate.lastSyncedAt : keep.lastSyncedAt,
          zoteroCollectionKeys: mergedCollections,
          authors: keep.authors.length > 0 ? keep.authors : duplicate.authors,
          year: keep.year ?? duplicate.year,
          venue: keep.venue ?? duplicate.venue,
          volume: keep.volume ?? duplicate.volume,
          issue: keep.issue ?? duplicate.issue,
          pages: keep.pages ?? duplicate.pages,
          doi: keep.doi ?? duplicate.doi,
          url: keep.url ?? duplicate.url,
          abstract: mergedAbstract,
          localPdfPath: mergedLocalPdf,
          tags: mergedTags,
          updatedAt: nowDate,
        })
        .where(eq(references.id, keep.id));

      if (actor?.type === "api_token") {
        await writeAuditLog(
          {
            actorType: "api_token",
            action: "agent_mutation",
            userId: actor.userId,
            tokenPrefix: actor.tokenPrefix,
            target: { type: "reference", id: keep.id },
          },
          tx,
        );
      }

      return {
        keepId: keep.id,
        deletedDuplicateId: duplicate.id,
        guardTier: currentGuardTier,
        transferredZoteroIdentity: transfersZoteroIdentity,
        resultingZoteroKey,
        papersMoved,
        papersCombined,
      };
    },
    { behavior: "immediate" },
  );
}
