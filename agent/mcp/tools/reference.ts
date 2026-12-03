import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RisetKitClient } from "../../client";
import { formatMcpError, formatMcpJson } from "../../format";

const LIBRARY_FACET_ENUM = z.enum([
  "all",
  "modified",
  "trashed",
  "local_only",
  "has_pdf",
  "unlinked",
]);
const SOTA_FILTER_ENUM = z.enum(["all", "in_sota", "not_in_sota"]);
const READ_STATUS_ENUM = z.enum(["unread", "reading", "read"]);
const VERIFICATION_STATUS_ENUM = z.enum(["unverified", "verified"]);

const AUTHOR_SCHEMA = z.object({
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().min(1),
  creatorType: z.string().trim().optional(),
});

export function registerReferenceTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "list_paper_references",
    {
      description: "List references linked to a paper, including SOTA fields, read status, and verification status.",
      inputSchema: {
        paperId: z.string().trim().min(1),
        sotaFilter: SOTA_FILTER_ENUM.optional().default("all"),
        readStatus: READ_STATUS_ENUM.optional(),
        verificationStatus: VERIFICATION_STATUS_ENUM.optional(),
        citedSection: z.string().trim().min(1).optional(),
        search: z.string().trim().optional(),
      },
    },
    async (args) => {
      try {
        const result = await getClient().reference.listForPaper.query(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "search_library_references",
    {
      description: "Search and filter references in the global shared reference library.",
      inputSchema: {
        search: z.string().trim().optional(),
        facet: LIBRARY_FACET_ENUM.optional().default("all"),
        limit: z.number().int().min(1).max(100).optional().default(50),
        offset: z.number().int().min(0).optional().default(0),
      },
    },
    async (args) => {
      try {
        const result = await getClient().reference.listLibrary.query(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "upsert_reference",
    {
      description:
        "Create or update a reference in the shared library (supports auto-hydrating from Zotero when only zoteroKey is given).",
      inputSchema: {
        id: z.string().trim().min(1).optional(),
        zoteroKey: z.string().nullable().optional(),
        zoteroUrl: z.string().nullable().optional(),
        zoteroVersion: z.number().int().nonnegative().nullable().optional(),
        zoteroCollectionKeys: z.array(z.string().trim().min(1)).optional(),
        itemType: z.string().trim().min(1).optional(),
        title: z.string().trim().min(1).optional(),
        authors: z.array(AUTHOR_SCHEMA).optional(),
        year: z.number().int().min(1000).max(3000).nullable().optional(),
        venue: z.string().nullable().optional(),
        volume: z.string().nullable().optional(),
        issue: z.string().nullable().optional(),
        pages: z.string().nullable().optional(),
        doi: z.string().nullable().optional(),
        url: z.string().nullable().optional(),
        abstract: z.string().nullable().optional(),
        tags: z.array(z.string().trim().min(1)).optional(),
        localPdfPath: z.string().nullable().optional(),
      },
    },
    async (args) => {
      try {
        const result = await getClient().reference.upsert.mutate(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "merge_references",
    {
      description:
        "Preview (dryRun=true) or transactionally merge a duplicate reference into a kept reference, preserving SOTA rows and transferring sole Zotero identity.",
      inputSchema: {
        keepId: z.string().trim().min(1),
        duplicateId: z.string().trim().min(1),
        confirmActiveZoteroDuplicate: z.boolean().optional(),
        dryRun: z.boolean().optional().default(false),
        expectedKeepUpdatedAt: z.union([z.number().int().nonnegative(), z.string().min(1)]).optional(),
        expectedDuplicateUpdatedAt: z.union([z.number().int().nonnegative(), z.string().min(1)]).optional(),
        expectedGuardTier: z.enum(["direct", "confirm_both_active"]).optional(),
      },
    },
    async ({
      keepId,
      duplicateId,
      confirmActiveZoteroDuplicate,
      dryRun,
      expectedKeepUpdatedAt,
      expectedDuplicateUpdatedAt,
      expectedGuardTier,
    }) => {
      try {
        const client = getClient();
        if (dryRun) {
          const preview = await client.reference.previewMerge.query({ keepId, duplicateId });
          return formatMcpJson(preview);
        }

        let keepTs = expectedKeepUpdatedAt;
        let dupTs = expectedDuplicateUpdatedAt;
        let guardTier = expectedGuardTier;
        if (keepTs === undefined || dupTs === undefined || guardTier === undefined) {
          const preview = await client.reference.previewMerge.query({ keepId, duplicateId });
          keepTs = keepTs ?? preview.expectedKeepUpdatedAt.getTime();
          dupTs = dupTs ?? preview.expectedDuplicateUpdatedAt.getTime();
          guardTier = guardTier ?? preview.expectedGuardTier;
        }

        const merged = await client.reference.merge.mutate({
          keepId,
          duplicateId,
          expectedKeepUpdatedAt: keepTs,
          expectedDuplicateUpdatedAt: dupTs,
          expectedGuardTier: guardTier,
          confirmActiveZoteroDuplicate,
        });
        return formatMcpJson(merged);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "link_reference",
    {
      description: "Link a library reference to a paper with optional initial SOTA/review flags.",
      inputSchema: {
        paperId: z.string().trim().min(1),
        referenceId: z.string().trim().min(1),
        inSotaTable: z.boolean().optional(),
        readStatus: READ_STATUS_ENUM.optional(),
        verificationStatus: VERIFICATION_STATUS_ENUM.optional(),
        citedInSections: z.array(z.string().trim().min(1)).optional(),
        relevanceNotes: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const result = await getClient().reference.link.mutate(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "unlink_reference",
    {
      description: "Unlink a reference from a paper (Zotero and global library remain untouched).",
      inputSchema: {
        id: z.string().trim().min(1).optional(),
        paperId: z.string().trim().min(1).optional(),
        referenceId: z.string().trim().min(1).optional(),
      },
    },
    async ({ id, paperId, referenceId }) => {
      try {
        const client = getClient();
        if (id) {
          const result = await client.reference.unlink.mutate({ id });
          return formatMcpJson(result);
        }
        if (paperId && referenceId) {
          const result = await client.reference.unlink.mutate({ paperId, referenceId });
          return formatMcpJson(result);
        }
        throw new Error("Provide either id (paperReferenceId) or both paperId and referenceId.");
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "update_paper_reference",
    {
      description:
        "Update per-paper reference state (inSotaTable, readStatus, verificationStatus, citedInSections, relevanceNotes) and/or patch SOTA cell fields.",
      inputSchema: {
        paperReferenceId: z.string().trim().min(1),
        inSotaTable: z.boolean().optional(),
        readStatus: READ_STATUS_ENUM.optional(),
        verificationStatus: VERIFICATION_STATUS_ENUM.optional(),
        citedInSections: z.array(z.string().trim().min(1)).optional(),
        relevanceNotes: z.string().optional(),
        sotaKey: z.string().trim().min(1).optional(),
        sotaValue: z.string().optional(),
        sotaFields: z.record(z.string(), z.string()).optional(),
        expectedUpdatedAt: z.union([z.number().int().nonnegative(), z.string().min(1)]).optional(),
        force: z.boolean().optional(),
      },
    },
    async ({
      paperReferenceId,
      inSotaTable,
      readStatus,
      verificationStatus,
      citedInSections,
      relevanceNotes,
      sotaKey,
      sotaValue,
      sotaFields,
      expectedUpdatedAt,
      force,
    }) => {
      try {
        const client = getClient();
        const hasMeta =
          inSotaTable !== undefined ||
          readStatus !== undefined ||
          verificationStatus !== undefined ||
          citedInSections !== undefined ||
          relevanceNotes !== undefined;

        const sotaEntries: Array<[string, string]> = [];
        if (sotaFields) {
          sotaEntries.push(...Object.entries(sotaFields));
        }
        if (sotaKey !== undefined || sotaValue !== undefined) {
          if (sotaKey === undefined || sotaValue === undefined) {
            throw new Error("Provide both sotaKey and sotaValue together.");
          }
          sotaEntries.push([sotaKey, sotaValue]);
        }

        if (!hasMeta && sotaEntries.length === 0) {
          throw new Error("Provide at least one metadata field or SOTA cell update.");
        }

        let metaResult: unknown;
        let nextExpected = expectedUpdatedAt;
        if (hasMeta) {
          const updated = await client.reference.updatePaperRef.mutate({
            id: paperReferenceId,
            inSotaTable,
            readStatus,
            verificationStatus,
            citedInSections,
            relevanceNotes,
          });
          metaResult = updated;
          if (nextExpected === undefined) {
            nextExpected = updated.updatedAt.getTime();
          }
        }

        let lastPatch: unknown;
        for (const [key, value] of sotaEntries) {
          const patched = await client.reference.patchSotaField.mutate({
            paperReferenceId,
            key,
            value,
            expectedUpdatedAt: nextExpected ?? 0,
            force: nextExpected === undefined ? true : Boolean(force),
          });
          lastPatch = patched;
          nextExpected = patched.updatedAt.getTime();
        }

        return formatMcpJson(
          lastPatch && metaResult
            ? { paperRef: metaResult, sotaPatch: lastPatch }
            : (lastPatch ?? metaResult),
        );
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
