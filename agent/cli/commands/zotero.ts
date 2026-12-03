import type { RisetKitClient } from "../../client";
import { formatCliOutput, renderLines } from "../../format";
import {
  CliUsageError,
  getBooleanFlag,
  getCsvFlag,
  getJsonFlag,
  getNumberFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

const SYNC_BOOLEAN_FLAGS = new Set(["recursive", "include-subcollections", "force", "auto-link"]);

const ZOTERO_USAGE = [
  "Usage: risetkit zotero <subcommand>",
  "",
  "Subcommands:",
  "  collections [--json]",
  "  sync [--collection <key>] [--paper <paperId>] [--recursive] [--include-subcollections] [--force] [--auto-link | --no-auto-link] [--checkpoint-json '<json>'] [--json]",
  "  push <referenceId> [--collection-keys k1,k2] [--tags t1,t2] [--expected-zotero-version <num>] [--existing-remote-date <str>] [--write-token <tok>] [--json]",
].join("\n");

type SyncCheckpointArg = {
  nextScopeIndex: number;
  nextStart: number;
  processed: number;
};

export async function runZoteroSync(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const parsed = parseCliArgs(argv, SYNC_BOOLEAN_FLAGS);
  if (getBooleanFlag(parsed, "help")) {
    return ZOTERO_USAGE;
  }

  const json = Boolean(getBooleanFlag(parsed, "json"));
  const collectionKey = getStringFlag(parsed, "collection", "collection-key") ?? parsed.positionals[0];
  const paperId = getStringFlag(parsed, "paper", "paper-id");
  const recursive = Boolean(getBooleanFlag(parsed, "recursive"));
  const includeSubcollections = Boolean(getBooleanFlag(parsed, "include-subcollections")) || recursive;
  const force = Boolean(getBooleanFlag(parsed, "force"));
  const autoLink = getBooleanFlag(parsed, "auto-link") ?? true;
  const checkpoint = getJsonFlag<SyncCheckpointArg>(parsed, "checkpoint-json");

  const result = await client.zotero.syncCollection.mutate({
    collectionKey,
    paperId,
    autoLink,
    includeSubcollections,
    recursive,
    force,
    checkpoint,
  });

  return formatCliOutput(result, {
    json,
    renderText: () =>
      renderLines([
        `Zotero sync status: ${result.status}`,
        `Added: ${result.added} · Updated: ${result.updated} · Linked: ${result.linked} · Marked deleted: ${result.markedDeleted}`,
        ...(result.skippedLocallyModified.length > 0
          ? [`Skipped locally modified: ${result.skippedLocallyModified.join(", ")}`]
          : []),
        ...(result.checkpoint
          ? [`Checkpoint: ${JSON.stringify(result.checkpoint)}`]
          : []),
      ]),
  });
}

export async function runZoteroCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return ZOTERO_USAGE;
  }

  if (subcommand === "sync") {
    return runZoteroSync(client, rest);
  }

  const parsed = parseCliArgs(rest);
  if (getBooleanFlag(parsed, "help")) {
    return ZOTERO_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "collections") {
    const result = await client.zotero.listCollections.query();
    return formatCliOutput(result, {
      json,
      renderText: () => {
        if (result.collections.length === 0) return "No Zotero collections found.";
        return renderLines(
          result.collections.map(
            (col) =>
              `- ${col.name} (${col.key})${col.parentCollection ? ` [parent: ${col.parentCollection}]` : ""} · ${col.numItems} items`,
          ),
        );
      },
    });
  }

  if (subcommand === "push") {
    const referenceId = getStringFlag(parsed, "ref", "reference-id", "id") ?? parsed.positionals[0];
    if (!referenceId) {
      throw new CliUsageError("Usage: risetkit zotero push <referenceId> [options]");
    }
    const result = await client.zotero.pushReference.mutate({
      referenceId,
      collectionKeys: getCsvFlag(parsed, "collection-keys"),
      tags: getCsvFlag(parsed, "tags"),
      expectedZoteroVersion: getNumberFlag(parsed, "expected-zotero-version"),
      existingRemoteDate: getStringFlag(parsed, "existing-remote-date"),
      writeToken: getStringFlag(parsed, "write-token"),
    });
    return formatCliOutput(result, {
      json,
      renderText: () => {
        if (result.status === "conflict_412") {
          return `Conflict (HTTP 412) pushing reference ${result.referenceId}. Remote version differs; reconcile and retry with --expected-zotero-version.`;
        }
        return `Pushed reference ${result.referenceId} -> Zotero ${result.zoteroKey} (v${result.zoteroVersion ?? "?"})`;
      },
    });
  }

  throw new CliUsageError(`Unknown zotero subcommand "${subcommand}".\n\n${ZOTERO_USAGE}`);
}
