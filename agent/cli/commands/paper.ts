import { resolveResearchId, type RisetKitClient } from "../../client";
import { formatCliOutput, renderLines } from "../../format";
import {
  assertEnumValue,
  CliUsageError,
  getBooleanFlag,
  getCsvFlag,
  getJsonFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

const PAPER_TYPES = [
  "thesis",
  "proposal",
  "journal_article",
  "conference_paper",
  "presentation",
  "other",
] as const;

const PAPER_STATUSES = ["draft", "review", "submitted", "published", "archived"] as const;
const BOOLEAN_FLAGS = new Set(["force", "replace-cells"]);

const PAPER_USAGE = [
  "Usage: risetkit paper <subcommand>",
  "",
  "Subcommands:",
  "  list [--research <slug> | --research-id <id>] [--type <type>] [--status <status>] [--json]",
  "  get <paperId> [--json]",
  "  create [--research <slug> | --research-id <id>] --title <title> [--type <type>] [--status <status>] [--abstract <text>] [--keywords k1,k2] [--doc-url <url>] [--zotero-collection-key <key>] [--zotero-collection-name <name>] [--json]",
  "  update <paperId> [--title <title>] [--type <type>] [--status <status>] [--abstract <text>] [--keywords k1,k2] [--doc-url <url>] [--zotero-collection-key <key>] [--zotero-collection-name <name>] [--json]",
  "  upsert [--id <paperId>] [--research <slug> | --research-id <id>] [--title <title>] [...] [--json]",
  "  set-proposed-row <paperId> [--label <label>] [--cells-json '<json>'] [--key <colKey> --value <text>] [--expected-updated-at <ts>] [--force] [--replace-cells] [--json]",
  "  update-sota-columns <paperId> --columns-json '<json>' [--json]",
].join("\n");

type SotaColumnArg = { key: string; label: string; hidden?: boolean };

function parseExpectedUpdatedAt(raw: string | undefined): number | string | undefined {
  if (raw === undefined) return undefined;
  const asNum = Number(raw);
  return Number.isInteger(asNum) && asNum >= 0 ? asNum : raw;
}

export async function runPaperCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return PAPER_USAGE;
  }

  const parsed = parseCliArgs(rest, BOOLEAN_FLAGS);
  if (getBooleanFlag(parsed, "help")) {
    return PAPER_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "list") {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const rawType = getStringFlag(parsed, "type");
    const rawStatus = getStringFlag(parsed, "status");
    const papers = await client.paper.list.query({
      researchId,
      type: rawType ? assertEnumValue(rawType, PAPER_TYPES, "--type") : undefined,
      status: rawStatus ? assertEnumValue(rawStatus, PAPER_STATUSES, "--status") : undefined,
    });
    return formatCliOutput(papers, {
      json,
      renderText: () => {
        if (papers.length === 0) return "No papers found.";
        return renderLines(
          papers.map(
            (paper) =>
              `- ${paper.title} [${paper.type} · ${paper.status}] (${paper.refCount} refs, ${paper.sotaCount} SOTA) (id: ${paper.id})`,
          ),
        );
      },
    });
  }

  if (subcommand === "get") {
    const id = getStringFlag(parsed, "id", "paper") ?? parsed.positionals[0];
    if (!id) throw new CliUsageError("Usage: risetkit paper get <paperId>");
    const paper = await client.paper.get.query({ id });
    return formatCliOutput(paper, {
      json,
      renderText: () =>
        renderLines([
          `${paper.title} (${paper.type} · ${paper.status})`,
          `ID: ${paper.id}`,
          `Research: ${paper.research.slug} (${paper.research.id})`,
          `References: ${paper.refCount} · SOTA Rows: ${paper.sotaCount}`,
          `SOTA Columns: ${paper.sotaColumns.map((col) => (col.hidden ? `${col.key}[hidden]` : col.key)).join(", ")}`,
          ...(paper.docUrl ? [`Document: ${paper.docUrl}`] : []),
          ...(paper.effectiveZoteroCollectionKey
            ? [
                `Zotero Collection (${paper.zoteroCollectionSource}): ${paper.effectiveZoteroCollectionName ?? ""} (${paper.effectiveZoteroCollectionKey})`.trim(),
              ]
            : []),
        ]),
    });
  }

  if (subcommand === "create" || (subcommand === "upsert" && !getStringFlag(parsed, "id"))) {
    const researchId = await resolveResearchId(client, {
      researchId: getStringFlag(parsed, "research-id"),
      slug: getStringFlag(parsed, "research", "slug"),
    });
    const title = getRequiredStringFlag(parsed, "title");
    const rawType = getStringFlag(parsed, "type");
    const rawStatus = getStringFlag(parsed, "status");
    const created = await client.paper.create.mutate({
      researchId,
      title,
      type: rawType ? assertEnumValue(rawType, PAPER_TYPES, "--type") : undefined,
      status: rawStatus ? assertEnumValue(rawStatus, PAPER_STATUSES, "--status") : undefined,
      abstract: getStringFlag(parsed, "abstract"),
      keywords: getCsvFlag(parsed, "keywords"),
      docUrl: getStringFlag(parsed, "doc-url"),
      zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
      zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
      sotaColumns: getJsonFlag<SotaColumnArg[]>(parsed, "sota-columns-json"),
    });
    return formatCliOutput(created, {
      json,
      renderText: () => `Created paper "${created.title}" (id: ${created.id})`,
    });
  }

  if (subcommand === "update" || subcommand === "upsert") {
    const id = getStringFlag(parsed, "id", "paper") ?? parsed.positionals[0];
    if (!id) throw new CliUsageError("Usage: risetkit paper update <paperId> [options]");
    const rawType = getStringFlag(parsed, "type");
    const rawStatus = getStringFlag(parsed, "status");
    const updated = await client.paper.update.mutate({
      id,
      title: getStringFlag(parsed, "title"),
      type: rawType ? assertEnumValue(rawType, PAPER_TYPES, "--type") : undefined,
      status: rawStatus ? assertEnumValue(rawStatus, PAPER_STATUSES, "--status") : undefined,
      abstract: getStringFlag(parsed, "abstract"),
      keywords: getCsvFlag(parsed, "keywords"),
      docUrl: getStringFlag(parsed, "doc-url"),
      zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
      zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
    });
    return formatCliOutput(updated, {
      json,
      renderText: () => `Updated paper "${updated.title}" (id: ${updated.id})`,
    });
  }

  if (subcommand === "set-proposed-row") {
    const paperId = getStringFlag(parsed, "paper", "id") ?? parsed.positionals[0];
    if (!paperId) {
      throw new CliUsageError(
        "Usage: risetkit paper set-proposed-row <paperId> [--label <label>] [--cells-json '<json>'] [--key <k> --value <v>]",
      );
    }

    const label = getStringFlag(parsed, "label");
    const key = getStringFlag(parsed, "key");
    const value = getStringFlag(parsed, "value");
    const cellsJson = getJsonFlag<Record<string, string>>(parsed, "cells-json");
    const replaceCells = Boolean(getBooleanFlag(parsed, "replace-cells"));
    const expectedUpdatedAt = parseExpectedUpdatedAt(getStringFlag(parsed, "expected-updated-at"));
    const forceFlag = getBooleanFlag(parsed, "force");

    if (cellsJson !== undefined) {
      const current = await client.paper.get.query({ id: paperId });
      const baseLabel = current.proposedRow?.label ?? "Proposed Research";
      const baseCells = replaceCells ? {} : (current.proposedRow?.cells ?? {});
      const updated = await client.paper.update.mutate({
        id: paperId,
        proposedRow: {
          label: label ?? baseLabel,
          cells: { ...baseCells, ...cellsJson },
        },
      });
      return formatCliOutput(updated, {
        json,
        renderText: () => `Updated proposed row on paper ${updated.id}`,
      });
    }

    if (key !== undefined || value !== undefined || label !== undefined) {
      if ((key !== undefined) !== (value !== undefined)) {
        throw new CliUsageError("Provide both --key and --value together.");
      }
      const patched = await client.paper.patchProposedCell.mutate({
        paperId,
        label,
        key,
        value,
        expectedUpdatedAt: expectedUpdatedAt ?? 0,
        force: expectedUpdatedAt === undefined ? true : Boolean(forceFlag),
      });
      return formatCliOutput(patched, {
        json,
        renderText: () => `Updated proposed row on paper ${patched.paperId}`,
      });
    }

    throw new CliUsageError("Provide --cells-json, --label, or --key and --value.");
  }

  if (subcommand === "update-sota-columns") {
    const paperId = getStringFlag(parsed, "paper", "id") ?? parsed.positionals[0];
    if (!paperId) {
      throw new CliUsageError(
        "Usage: risetkit paper update-sota-columns <paperId> --columns-json '<json>'",
      );
    }
    const columns = getJsonFlag<SotaColumnArg[]>(parsed, "columns-json");
    if (!Array.isArray(columns) || columns.length === 0) {
      throw new CliUsageError("--columns-json must be a non-empty JSON array of { key, label, hidden? }.");
    }
    const updated = await client.paper.updateSotaColumns.mutate({
      paperId,
      columns,
    });
    return formatCliOutput(updated, {
      json,
      renderText: () =>
        `Updated SOTA columns on paper ${updated.id}: ${updated.sotaColumns.map((col) => col.key).join(", ")}`,
    });
  }

  throw new CliUsageError(`Unknown paper subcommand "${subcommand}".\n\n${PAPER_USAGE}`);
}
