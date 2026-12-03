import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatMcpError, formatMcpJson } from "../../format";

const RESEARCH_STATUS_ENUM = z.enum(["active", "deferred", "completed", "archived"]);
const RESEARCH_FILTER_STATUS_ENUM = z.enum(["active", "deferred", "completed", "archived", "all"]);
const ARTIFACT_TYPE_ENUM = z.enum([
  "drawio",
  "cloud_doc",
  "slides",
  "pdf_folder",
  "repo",
  "link",
  "other",
]);
const ARTIFACT_FILTER_ENUM = z.enum([
  "drawio",
  "cloud_doc",
  "slides",
  "pdf_folder",
  "repo",
  "link",
  "other",
  "all",
]);

export function registerResearchTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "list_researches",
    {
      description: "List research projects with optional status filter and search query.",
      inputSchema: {
        status: RESEARCH_FILTER_STATUS_ENUM.optional().default("all"),
        search: z.string().trim().optional(),
      },
    },
    async ({ status, search }) => {
      try {
        const result = await getClient().research.list.query({ status, search });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "get_research",
    {
      description: "Get full metadata, abstract, paths, and artifacts for a research project by slug.",
      inputSchema: {
        slug: z.string().trim().min(1),
      },
    },
    async ({ slug }) => {
      try {
        const result = await getClient().research.getBySlug.query({ slug });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "upsert_research",
    {
      description:
        "Create a new research project or update an existing one (by id or existing slug).",
      inputSchema: {
        id: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        title: z.string().trim().min(1).optional(),
        abstract: z.string().optional(),
        keywords: z.array(z.string().trim()).optional(),
        status: RESEARCH_STATUS_ENUM.optional(),
        isPrimaryFocus: z.boolean().optional(),
        sourceDocUrl: z.string().nullable().optional(),
        workspacePath: z.string().nullable().optional(),
        repoPath: z.string().nullable().optional(),
        zoteroCollectionKey: z.string().nullable().optional(),
        zoteroCollectionName: z.string().nullable().optional(),
      },
    },
    async (args) => {
      try {
        const client = getClient();
        let targetId = args.id;
        if (!targetId && args.slug) {
          try {
            const existing = await client.research.getBySlug.query({ slug: args.slug });
            targetId = existing.id;
          } catch {
            targetId = undefined;
          }
        }

        if (targetId) {
          const updated = await client.research.update.mutate({
            id: targetId,
            title: args.title,
            slug: args.id ? args.slug : undefined,
            abstract: args.abstract,
            keywords: args.keywords,
            status: args.status,
            isPrimaryFocus: args.isPrimaryFocus,
            sourceDocUrl: args.sourceDocUrl,
            workspacePath: args.workspacePath,
            repoPath: args.repoPath,
            zoteroCollectionKey: args.zoteroCollectionKey,
            zoteroCollectionName: args.zoteroCollectionName,
          });
          return formatMcpJson(updated);
        }

        if (!args.title || !args.slug) {
          throw new Error("Creating a new research project requires both title and slug.");
        }

        const created = await client.research.create.mutate({
          title: args.title,
          slug: args.slug,
          abstract: args.abstract,
          keywords: args.keywords,
          status: args.status,
          isPrimaryFocus: args.isPrimaryFocus,
          sourceDocUrl: args.sourceDocUrl,
          workspacePath: args.workspacePath,
          repoPath: args.repoPath,
          zoteroCollectionKey: args.zoteroCollectionKey,
          zoteroCollectionName: args.zoteroCollectionName,
        });
        return formatMcpJson(created);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "set_primary_focus",
    {
      description: "Set or clear the Primary Focus research project (by researchId or slug).",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        isPrimaryFocus: z.boolean().optional().default(true),
      },
    },
    async ({ researchId, slug, isPrimaryFocus }) => {
      try {
        const client = getClient();
        const id = await resolveResearchId(client, { researchId, slug });
        const result = await client.research.setPrimaryFocus.mutate({ id, isPrimaryFocus });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "list_artifacts",
    {
      description: "List curated files and artifacts for a research project (defaults to Primary Focus).",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        type: ARTIFACT_FILTER_ENUM.optional().default("all"),
      },
    },
    async ({ researchId, slug, type }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.research.listArtifacts.query({
          researchId: resolvedResearchId,
          type,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "upsert_artifact",
    {
      description: "Create or update a file/artifact entry on a research project.",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        id: z.string().trim().min(1).optional(),
        label: z.string().trim().min(1),
        type: ARTIFACT_TYPE_ENUM,
        urlOrPath: z.string().trim().min(1),
        notes: z.string().nullable().optional(),
      },
    },
    async ({ researchId, slug, id, label, type, urlOrPath, notes }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.research.upsertArtifact.mutate({
          researchId: resolvedResearchId,
          artifact: { id, label, type, urlOrPath, notes },
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "delete_artifact",
    {
      description: "Remove an artifact entry from a research project.",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        artifactId: z.string().trim().min(1),
      },
    },
    async ({ researchId, slug, artifactId }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.research.deleteArtifact.mutate({
          researchId: resolvedResearchId,
          artifactId,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
