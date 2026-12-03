import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatMcpError, formatMcpJson } from "../../format";

const ACTION_STATUS_ENUM = z.enum(["open", "in_progress", "done"]);

const INLINE_ACTION_SCHEMA = z.object({
  title: z.string().trim().min(1),
  status: ACTION_STATUS_ENUM.optional().default("open"),
  dueDate: z.string().nullable().optional(),
});

export function registerAdvisingTools(server: McpServer, getClient: () => RisetKitClient): void {
  server.registerTool(
    "list_advising_notes",
    {
      description: "List advising meeting notes for a research project (defaults to Primary Focus).",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        paperId: z.string().trim().min(1).optional(),
      },
    },
    async ({ researchId, slug, paperId }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.advising.listNotes.query({
          researchId: resolvedResearchId,
          paperId,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "add_advising_note",
    {
      description:
        "Atomically create an advising meeting note with optional decisions, linked actionItems[], and idempotent clientRequestId.",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        paperId: z.string().trim().min(1).nullable().optional(),
        sessionDate: z.string().trim().min(1).describe("Session date in YYYY-MM-DD format."),
        title: z.string().trim().min(1),
        advisor: z.string().nullable().optional(),
        summary: z.string().optional().default(""),
        decisions: z.array(z.string().trim()).optional().default([]),
        actionItems: z.array(INLINE_ACTION_SCHEMA).optional().default([]),
        clientRequestId: z.string().trim().min(1).nullable().optional(),
      },
    },
    async ({
      researchId,
      slug,
      paperId,
      sessionDate,
      title,
      advisor,
      summary,
      decisions,
      actionItems,
      clientRequestId,
    }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.advising.createNote.mutate({
          researchId: resolvedResearchId,
          paperId,
          sessionDate,
          title,
          advisor,
          summary,
          decisions,
          actionItems,
          clientRequestId,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "update_advising_note",
    {
      description: "Update an existing advising meeting note.",
      inputSchema: {
        id: z.string().trim().min(1),
        paperId: z.string().trim().min(1).nullable().optional(),
        sessionDate: z.string().trim().min(1).optional(),
        title: z.string().trim().min(1).optional(),
        advisor: z.string().nullable().optional(),
        summary: z.string().optional(),
        decisions: z.array(z.string().trim()).optional(),
      },
    },
    async (args) => {
      try {
        const result = await getClient().advising.updateNote.mutate(args);
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "list_open_actions",
    {
      description:
        "List action items for a research project (defaults to open and in_progress items on Primary Focus).",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        includeDone: z.boolean().optional().default(false),
      },
    },
    async ({ researchId, slug, includeDone }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.advising.listActions.query({
          researchId: resolvedResearchId,
          openOnly: !includeDone,
          includeDone,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "add_action_item",
    {
      description: "Add a standalone or advising-note-linked action item under a research project.",
      inputSchema: {
        researchId: z.string().trim().min(1).optional(),
        slug: z.string().trim().min(1).optional(),
        advisingNoteId: z.string().trim().min(1).nullable().optional(),
        title: z.string().trim().min(1),
        status: ACTION_STATUS_ENUM.optional().default("open"),
        dueDate: z.string().nullable().optional(),
      },
    },
    async ({ researchId, slug, advisingNoteId, title, status, dueDate }) => {
      try {
        const client = getClient();
        const resolvedResearchId = await resolveResearchId(client, { researchId, slug });
        const result = await client.advising.createAction.mutate({
          researchId: resolvedResearchId,
          advisingNoteId,
          title,
          status,
          dueDate,
        });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );

  server.registerTool(
    "update_action_status",
    {
      description: "Update the status of an action item (open, in_progress, or done).",
      inputSchema: {
        id: z.string().trim().min(1),
        status: ACTION_STATUS_ENUM,
      },
    },
    async ({ id, status }) => {
      try {
        const result = await getClient().advising.updateActionStatus.mutate({ id, status });
        return formatMcpJson(result);
      } catch (error) {
        return formatMcpError(error);
      }
    },
  );
}
