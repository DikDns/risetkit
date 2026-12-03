import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { RisetKitClient } from "../../client";
import { formatMcpError, formatMcpText } from "../../format";

export function registerContextTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "get_context",
    {
      description:
        "Fetch the concise Markdown Agent Context bundle for the primary focus research project (or a specific slug/researchId).",
      inputSchema: {
        slug: z.string().trim().min(1).optional().describe("Optional research slug; defaults to Primary Focus."),
        researchId: z.string().trim().min(1).optional().describe("Optional research ID."),
      },
    },
    async ({ slug, researchId }) => {
      try {
        const client = getClient();
        const bundle = await client.research.getContextBundle.query(
          slug || researchId ? { slug, researchId } : undefined,
        );
        return formatMcpText(bundle.markdown);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
