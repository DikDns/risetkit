import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RisetKitClient } from "../../client";
import { formatMcpError, formatMcpJson } from "../../format";

const CHECKPOINT_SCHEMA = z.object({
  nextScopeIndex: z.number().int().min(0),
  nextStart: z.number().int().min(0),
  processed: z.number().int().min(0),
});

export function registerZoteroTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "list_zotero_collections",
    {
      description: "List available Zotero collections for the connected Zotero account.",
    },
    async () => {
      try {
        const result = await getClient().zotero.listCollections.query();
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "sync_zotero_collection",
    {
      description:
        "Sync a Zotero collection (or whole library) into RisetKit and optionally auto-link members to a paper.",
      inputSchema: {
        collectionKey: z.string().trim().min(1).optional(),
        paperId: z.string().trim().min(1).optional(),
        autoLink: z.boolean().optional().default(true),
        includeSubcollections: z.boolean().optional().default(false),
        recursive: z.boolean().optional().default(false),
        force: z.boolean().optional().default(false),
        checkpoint: CHECKPOINT_SCHEMA.optional(),
      },
    },
    async ({
      collectionKey,
      paperId,
      autoLink,
      includeSubcollections,
      recursive,
      force,
      checkpoint,
    }) => {
      try {
        const result = await getClient().zotero.syncCollection.mutate({
          collectionKey,
          paperId,
          autoLink,
          includeSubcollections: includeSubcollections || recursive,
          recursive,
          force,
          checkpoint,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "push_reference_to_zotero",
    {
      description:
        "Push local metadata changes (or create a new item) for a reference to the connected Zotero library.",
      inputSchema: {
        referenceId: z.string().trim().min(1),
        collectionKeys: z.array(z.string().trim().min(1)).optional(),
        tags: z.array(z.string().trim().min(1)).optional(),
        expectedZoteroVersion: z.number().int().nonnegative().optional(),
        existingRemoteDate: z.string().optional(),
        writeToken: z.string().trim().min(16).max(64).optional(),
      },
    },
    async (args) => {
      try {
        const result = await getClient().zotero.pushReference.mutate(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
