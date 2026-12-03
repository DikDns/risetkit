import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatCliOutput, renderLines } from "../../format";
import {
  CliUsageError,
  getBooleanFlag,
  getJsonFlag,
  getRepeatedStringFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

type InlineActionArg = {
  title: string;
  status?: "open" | "in_progress" | "done";
  dueDate?: string | null;
};

const ADVISING_USAGE = [
  "Usage: risetkit advising <subcommand>",
  "",
  "Subcommands:",
  "  list [--research <slug> | --research-id <id>] [--paper <paperId>] [--json]",
  "  add [--research <slug> | --research-id <id>] --title <title> --date <YYYY-MM-DD> [--paper <paperId>] [--advisor <name>] [--summary <markdown>] [--decision <text> ...] [--decisions-json '<json>'] [--actions-json '<json>'] [--client-request-id <id>] [--json]",
  "  update <noteId> [--paper <paperId>] [--date <YYYY-MM-DD>] [--title <title>] [--advisor <name>] [--summary <markdown>] [--decision <text> ...] [--decisions-json '<json>'] [--json]",
].join("\n");

function parseDecisions(parsed: ReturnType<typeof parseCliArgs>): string[] | undefined {
  const fromJson = getJsonFlag<string[]>(parsed, "decisions-json");
  const repeated = getRepeatedStringFlag(parsed, "decision");
  if (fromJson !== undefined && !Array.isArray(fromJson)) {
    throw new CliUsageError("--decisions-json must be a JSON array of strings.");
  }
  if (fromJson === undefined && repeated === undefined) {
    return undefined;
  }
  return [...(fromJson ?? []), ...(repeated ?? [])];
}

export async function runAdvisingCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return ADVISING_USAGE;
  }

  const parsed = parseCliArgs(rest);
  if (getBooleanFlag(parsed, "help")) {
    return ADVISING_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "list") {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const notes = await client.advising.listNotes.query({
      researchId,
      paperId: getStringFlag(parsed, "paper", "paper-id"),
    });
    return formatCliOutput(notes, {
      json,
      renderText: () => {
        if (notes.length === 0) return "No advising notes found.";
        return renderLines(
          notes.map((note) => {
            const advisor = note.advisor ? ` · ${note.advisor}` : "";
            const origin = note.createdVia === "api_token" && note.actorLabel ? ` [Added via CLI (${note.actorLabel})]` : "";
            return `- ${note.sessionDate} — ${note.title}${advisor}${origin} (${note.decisions.length} decisions, ${note.actionItems.length} actions) (id: ${note.id})`;
          }),
        );
      },
    });
  }

  if (subcommand === "add") {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const title = getRequiredStringFlag(parsed, "title");
    const sessionDate = getRequiredStringFlag(parsed, "date", "session-date");
    const decisions = parseDecisions(parsed);
    const actionItems = getJsonFlag<InlineActionArg[]>(parsed, "actions-json");
    if (actionItems !== undefined && !Array.isArray(actionItems)) {
      throw new CliUsageError("--actions-json must be a JSON array of { title, status?, dueDate? }.");
    }

    const created = await client.advising.createNote.mutate({
      researchId,
      paperId: getStringFlag(parsed, "paper", "paper-id"),
      sessionDate,
      title,
      advisor: getStringFlag(parsed, "advisor"),
      summary: getStringFlag(parsed, "summary") ?? "",
      decisions: decisions ?? [],
      actionItems: actionItems ?? [],
      clientRequestId: getStringFlag(parsed, "client-request-id"),
    });

    return formatCliOutput(created, {
      json,
      renderText: () =>
        `${created.deduplicated ? "Returned existing" : "Created"} advising note "${created.title}" (${created.sessionDate}, ${created.actionItems.length} actions) (id: ${created.id})`,
    });
  }

  if (subcommand === "update") {
    const id = getStringFlag(parsed, "id", "note") ?? parsed.positionals[0];
    if (!id) throw new CliUsageError("Usage: risetkit advising update <noteId> [options]");

    const updated = await client.advising.updateNote.mutate({
      id,
      paperId: getStringFlag(parsed, "paper", "paper-id"),
      sessionDate: getStringFlag(parsed, "date", "session-date"),
      title: getStringFlag(parsed, "title"),
      advisor: getStringFlag(parsed, "advisor"),
      summary: getStringFlag(parsed, "summary"),
      decisions: parseDecisions(parsed),
    });

    return formatCliOutput(updated, {
      json,
      renderText: () => `Updated advising note "${updated.title}" (id: ${updated.id})`,
    });
  }

  throw new CliUsageError(`Unknown advising subcommand "${subcommand}".\n\n${ADVISING_USAGE}`);
}
