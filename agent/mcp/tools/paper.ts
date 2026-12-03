import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatMcpError, formatMcpJson } from "../../format";

const PAPER_TYPE_ENUM = z.enum([
  "thesis",
  "proposal",
  "journal_article",
  "conference_paper",
  "presentation",
  "other",
]);

const PAPER_STATUS_ENUM = z.enum(["draft", "review", "submitted", "published", "archived"]);

const SOTA_COLUMN_SCHEMA = z.object({
  key: z.string().trim().min(1),
  label: z.string().trim().min(1),
  hidden: z.boolean().optional(),
});

export function registerPaperTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "list_papers",
    {
      description: "List papers belonging to a research project (defaults to Primary Focus).",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        type: PAPER_TYPE_ENUM.optional(),
        status: PAPER_STATUS_ENUM.optional(),
      },
    },
    async ({ researchId, slug, type, status }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.paper.list.query({
          researchId: resolvedResearchId,
          type,
          status,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "get_paper",
    {
      description: "Get detailed metadata, SOTA columns, proposed row, and counts for a paper.",
      inputSchema: {
        paperId: z.string().trim().min(1),
      },
    },
    async ({ paperId }) => {
      try {
        const result = await getClient().paper.get.query({ id: paperId });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "upsert_paper",
    {
      description: "Create a new paper or update an existing paper when id is provided.",
      inputSchema: {
        id: z.string().trim().min(1).optional(),
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        title: z.string().trim().min(1).optional(),
        type: PAPER_TYPE_ENUM.optional(),
        status: PAPER_STATUS_ENUM.optional(),
        abstract: z.string().nullable().optional(),
        keywords: z.array(z.string().trim().min(1)).nullable().optional(),
        docUrl: z.string().nullable().optional(),
        zoteroCollectionKey: z.string().nullable().optional(),
        zoteroCollectionName: z.string().nullable().optional(),
        sotaColumns: z.array(SOTA_COLUMN_SCHEMA).optional(),
      },
    },
    async (args) => {
      try {
        const client = getClient();
        if (args.id) {
          const updated = await client.paper.update.mutate({
            id: args.id,
            title: args.title,
            type: args.type,
            status: args.status,
            abstract: args.abstract,
            keywords: args.keywords,
            docUrl: args.docUrl,
            zoteroCollectionKey: args.zoteroCollectionKey,
            zoteroCollectionName: args.zoteroCollectionName,
          });
          return formatMcpJson(updated);
        }

        if (!args.title) {
          throw new Error("Creating a new paper requires title.");
        }
        const resolvedResearchId = await resolveResearchId(client, {
          researchId: args.researchId,
          slug: args.slug,
        });
        const created = await client.paper.create.mutate({
          researchId: resolvedResearchId,
          title: args.title,
          type: args.type,
          status: args.status,
          abstract: args.abstract,
          keywords: args.keywords,
          docUrl: args.docUrl,
          zoteroCollectionKey: args.zoteroCollectionKey,
          zoteroCollectionName: args.zoteroCollectionName,
          sotaColumns: args.sotaColumns,
        });
        return formatMcpJson(created);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "set_proposed_row",
    {
      description:
        "Update the Proposed Research comparison row for a paper (either a single cell via key/value with optional optimistic concurrency or bulk cells map).",
      inputSchema: {
        paperId: z.string().trim().min(1),
        label: z.string().optional(),
        key: z.string().trim().min(1).optional(),
        value: z.string().optional(),
        cells: z.record(z.string(), z.string()).optional(),
        replaceCells: z.boolean().optional().default(false),
        expectedUpdatedAt: z.union([z.number().int().nonnegative(), z.string().min(1)]).optional(),
        force: z.boolean().optional(),
      },
    },
    async ({ paperId, label, key, value, cells, replaceCells, expectedUpdatedAt, force }) => {
      try {
        const client = getClient();
        if (cells !== undefined) {
          const current = await client.paper.get.query({ id: paperId });
          const baseLabel = current.proposedRow?.label ?? "Proposed Research";
          const baseCells = replaceCells ? {} : (current.proposedRow?.cells ?? {});
          const updated = await client.paper.update.mutate({
            id: paperId,
            proposedRow: {
              label: label ?? baseLabel,
              cells: { ...baseCells, ...cells },
            },
          });
          return formatMcpJson(updated);
        }

        if ((key !== undefined) !== (value !== undefined)) {
          throw new Error("Provide both key and value when patching a single cell.");
        }
        if (key === undefined && label === undefined) {
          throw new Error("Provide cells, label, or key and value.");
        }

        const patched = await client.paper.patchProposedCell.mutate({
          paperId,
          label,
          key,
          value,
          expectedUpdatedAt: expectedUpdatedAt ?? 0,
          force: expectedUpdatedAt === undefined ? true : Boolean(force),
        });
        return formatMcpJson(patched);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "update_sota_columns",
    {
      description:
        "Update the ordered SOTA table column definitions for a paper (at least one column must remain visible).",
      inputSchema: {
        paperId: z.string().trim().min(1),
        columns: z.array(SOTA_COLUMN_SCHEMA).min(1),
      },
    },
    async ({ paperId, columns }) => {
      try {
        const result = await getClient().paper.updateSotaColumns.mutate({ paperId, columns });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
