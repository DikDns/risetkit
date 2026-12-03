import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatCliOutput, renderLines } from "../../format";
import {
  assertEnumValue,
  CliUsageError,
  getBooleanFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

const ACTION_STATUSES = ["open", "in_progress", "done"] as const;
const BOOLEAN_FLAGS = new Set(["include-done", "open-only"]);

const ACTION_USAGE = [
  "Usage: risetkit action <subcommand>",
  "",
  "Subcommands:",
  "  list [--research <slug> | --research-id <id>] [--include-done | --open-only] [--json]",
  "  add [--research <slug> | --research-id <id>] --title <title> [--note <advisingNoteId>] [--status open|in_progress|done] [--due <YYYY-MM-DD>] [--json]",
  "  status <actionId> <open|in_progress|done> [--json]",
  "  done <actionId> [--json]",
].join("\n");

export async function runActionCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return ACTION_USAGE;
  }

  const parsed = parseCliArgs(rest, BOOLEAN_FLAGS);
  if (getBooleanFlag(parsed, "help")) {
    return ACTION_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "list") {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const includeDone = getBooleanFlag(parsed, "include-done");
    const openOnly = getBooleanFlag(parsed, "open-only") ?? (includeDone ? false : true);
    const result = await client.advising.listActions.query({
      researchId,
      openOnly,
      includeDone,
    });
    return formatCliOutput(result, {
      json,
      renderText: () => {
        if (result.items.length === 0) return "No action items found.";
        return renderLines([
          `Actions (${result.counts.open} open · ${result.counts.inProgress} in progress · ${result.counts.done} done):`,
          ...result.items.map((item) => {
            const due = item.dueDate ? ` · due ${item.dueDate}` : "";
            const source = item.note ? ` · from ${item.note.sessionDate}` : " · standalone";
            return `- [${item.status}] ${item.title}${due}${source} (id: ${item.id})`;
          }),
        ]);
      },
    });
  }

  if (subcommand === "add") {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const title = getRequiredStringFlag(parsed, "title");
    const rawStatus = getStringFlag(parsed, "status");
    const created = await client.advising.createAction.mutate({
      researchId,
      advisingNoteId: getStringFlag(parsed, "note", "advising-note-id"),
      title,
      status: rawStatus ? assertEnumValue(rawStatus, ACTION_STATUSES, "--status") : undefined,
      dueDate: getStringFlag(parsed, "due", "due-date"),
    });
    return formatCliOutput(created, {
      json,
      renderText: () => `Created action "${created.title}" [${created.status}] (id: ${created.id})`,
    });
  }

  if (subcommand === "status" || subcommand === "done") {
    const id = getStringFlag(parsed, "id") ?? parsed.positionals[0];
    const rawStatus =
      subcommand === "done"
        ? "done"
        : (getStringFlag(parsed, "status") ?? parsed.positionals[1]);

    if (!id || !rawStatus) {
      throw new CliUsageError("Usage: risetkit action status <actionId> <open|in_progress|done>");
    }

    const status = assertEnumValue(rawStatus, ACTION_STATUSES, "status");
    const updated = await client.advising.updateActionStatus.mutate({ id, status });
    return formatCliOutput(updated, {
      json,
      renderText: () => `Updated action "${updated.title}" -> ${updated.status} (id: ${updated.id})`,
    });
  }

  throw new CliUsageError(`Unknown action subcommand "${subcommand}".\n\n${ACTION_USAGE}`);
}
