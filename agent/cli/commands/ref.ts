import type { RisetKitClient } from "../../client";
import { formatAuthorsShort, formatCliOutput, renderLines } from "../../format";
import {
  assertEnumValue,
  CliUsageError,
  getBooleanFlag,
  getCsvFlag,
  getJsonFlag,
  getNumberFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";
import { runZoteroSync } from "./zotero";

const LIBRARY_FACETS = ["all", "modified", "trashed", "local_only", "has_pdf", "unlinked"] as const;
const SOTA_FILTERS = ["all", "in_sota", "not_in_sota"] as const;
const READ_STATUSES = ["unread", "reading", "read"] as const;
const VERIFICATION_STATUSES = ["unverified", "verified"] as const;

const BOOLEAN_FLAGS = new Set([
  "in-sota",
  "force",
  "dry-run",
  "confirm-active-zotero-duplicate",
]);

const REF_USAGE = [
  "Usage: risetkit ref <subcommand>",
  "",
  "Subcommands:",
  "  list --paper <paperId> [--sota all|in_sota|not_in_sota] [--read-status unread|reading|read] [--verification-status unverified|verified] [--cited-section <label>] [--search <query>] [--json]",
  "  search [<query>] [--query <query>] [--facet all|modified|trashed|local_only|has_pdf|unlinked] [--limit <n>] [--offset <n>] [--json]",
  "  upsert [--id <refId>] [--zotero-key <key>] [--title <title>] [--item-type <type>] [--authors-json '<json>'] [--year <yyyy>] [--venue <venue>] [--volume <v>] [--issue <i>] [--pages <p>] [--doi <doi>] [--url <url>] [--abstract <text>] [--tags t1,t2] [--local-pdf <path>] [--zotero-url <url>] [--zotero-version <n>] [--zotero-collection-keys k1,k2] [--json]",
  "  merge --keep <keepId> --duplicate <duplicateId> [--confirm-active-zotero-duplicate] [--dry-run] [--json]",
  "  link --paper <paperId> --ref <referenceId> [--in-sota] [--read-status <s>] [--verification-status <s>] [--cited-in s1,s2] [--relevance <notes>] [--json]",
  "  unlink (--id <paperRefId> | --paper <paperId> --ref <referenceId>) [--json]",
  "  update <paperRefId> [--in-sota | --no-in-sota] [--read-status <s>] [--verification-status <s>] [--cited-in s1,s2] [--relevance <notes>] [--sota-key <k> --sota-value <v>] [--sota-fields-json '<json>'] [--expected-updated-at <ts>] [--force] [--json]",
  "  sota-set <paperRefId> --key <colKey> --value <text> [--expected-updated-at <ts>] [--force] [--json]",
  "  sync-zotero [--collection <key>] [--paper <paperId>] [--recursive] [--force] [--auto-link | --no-auto-link] [--json]",
].join("\n");

type AuthorArg = { firstName?: string; lastName: string; creatorType?: string };

function parseExpectedUpdatedAt(raw: string | undefined): number | string | undefined {
  if (raw === undefined) return undefined;
  const asNum = Number(raw);
  return Number.isInteger(asNum) && asNum >= 0 ? asNum : raw;
}

export async function runRefCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return REF_USAGE;
  }

  if (subcommand === "sync-zotero") {
    return runZoteroSync(client, rest);
  }

  const parsed = parseCliArgs(rest, BOOLEAN_FLAGS);
  if (getBooleanFlag(parsed, "help")) {
    return REF_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "list") {
    const paperId = getStringFlag(parsed, "paper", "paper-id") ?? parsed.positionals[0];
    if (!paperId) throw new CliUsageError("Usage: risetkit ref list --paper <paperId>");
    const rawSota = getStringFlag(parsed, "sota") ?? "all";
    const rawRead = getStringFlag(parsed, "read-status");
    const rawVerify = getStringFlag(parsed, "verification-status");
    const rows = await client.reference.listForPaper.query({
      paperId,
      sotaFilter: assertEnumValue(rawSota, SOTA_FILTERS, "--sota"),
      readStatus: rawRead ? assertEnumValue(rawRead, READ_STATUSES, "--read-status") : undefined,
      verificationStatus: rawVerify
        ? assertEnumValue(rawVerify, VERIFICATION_STATUSES, "--verification-status")
        : undefined,
      citedSection: getStringFlag(parsed, "cited-section"),
      search: getStringFlag(parsed, "search"),
    });
    return formatCliOutput(rows, {
      json,
      renderText: () => {
        if (rows.length === 0) return "No references linked to this paper.";
        return renderLines(
          rows.map((row) => {
            const authorYear = `${formatAuthorsShort(row.reference.authors)} (${row.reference.year ?? "n.d."})`;
            const badges = [
              row.inSotaTable ? "SOTA" : null,
              row.readStatus,
              row.verificationStatus,
            ]
              .filter(Boolean)
              .join(" · ");
            return `- ${authorYear} — ${row.reference.title} [${badges}] (paperRefId: ${row.id}, refId: ${row.referenceId})`;
          }),
        );
      },
    });
  }

  if (subcommand === "search") {
    const search = getStringFlag(parsed, "query", "search") ?? parsed.positionals[0];
    const rawFacet = getStringFlag(parsed, "facet") ?? "all";
    const limit = getNumberFlag(parsed, "limit") ?? 50;
    const offset = getNumberFlag(parsed, "offset") ?? 0;
    const result = await client.reference.listLibrary.query({
      search,
      facet: assertEnumValue(rawFacet, LIBRARY_FACETS, "--facet"),
      limit,
      offset,
    });
    return formatCliOutput(result, {
      json,
      renderText: () => {
        if (result.items.length === 0) return "No library references found.";
        return renderLines([
          `Showing ${result.items.length} of ${result.total} references:`,
          ...result.items.map(
            (ref) =>
              `- ${formatAuthorsShort(ref.authors)} (${ref.year ?? "n.d."}) — ${ref.title}${ref.zoteroKey ? ` [zotero:${ref.zoteroKey}]` : " [local]"} (id: ${ref.id})`,
          ),
        ]);
      },
    });
  }

  if (subcommand === "upsert") {
    const upserted = await client.reference.upsert.mutate({
      id: getStringFlag(parsed, "id"),
      zoteroKey: getStringFlag(parsed, "zotero-key"),
      zoteroUrl: getStringFlag(parsed, "zotero-url"),
      zoteroVersion: getNumberFlag(parsed, "zotero-version"),
      zoteroCollectionKeys: getCsvFlag(parsed, "zotero-collection-keys"),
      itemType: getStringFlag(parsed, "item-type"),
      title: getStringFlag(parsed, "title"),
      authors: getJsonFlag<AuthorArg[]>(parsed, "authors-json"),
      year: getNumberFlag(parsed, "year"),
      venue: getStringFlag(parsed, "venue"),
      volume: getStringFlag(parsed, "volume"),
      issue: getStringFlag(parsed, "issue"),
      pages: getStringFlag(parsed, "pages"),
      doi: getStringFlag(parsed, "doi"),
      url: getStringFlag(parsed, "url"),
      abstract: getStringFlag(parsed, "abstract"),
      tags: getCsvFlag(parsed, "tags"),
      localPdfPath: getStringFlag(parsed, "local-pdf", "local-pdf-path"),
    });
    return formatCliOutput(upserted, {
      json,
      renderText: () => `Saved reference "${upserted.title}" (id: ${upserted.id})`,
    });
  }

  if (subcommand === "merge") {
    const keepId = getRequiredStringFlag(parsed, "keep", "keep-id");
    const duplicateId = getRequiredStringFlag(parsed, "duplicate", "duplicate-id");
    const dryRun = Boolean(getBooleanFlag(parsed, "dry-run"));
    const confirmActiveZoteroDuplicate = getBooleanFlag(parsed, "confirm-active-zotero-duplicate");

    const preview = await client.reference.previewMerge.query({ keepId, duplicateId });
    if (dryRun) {
      return formatCliOutput(preview, {
        json,
        renderText: () =>
          renderLines([
            `Merge preview: keep ${preview.keep.id} ("${preview.keep.title}") <- duplicate ${preview.duplicate.id} ("${preview.duplicate.title}")`,
            `Guard tier: ${preview.guardTier} · Transfers Zotero key: ${preview.transfersZoteroIdentity ? "yes" : "no"}`,
            `Papers moved: ${preview.mergedSummary.papersMoved} · Papers combined: ${preview.mergedSummary.papersCombined}`,
          ]),
      });
    }

    const merged = await client.reference.merge.mutate({
      keepId,
      duplicateId,
      expectedKeepUpdatedAt: preview.expectedKeepUpdatedAt,
      expectedDuplicateUpdatedAt: preview.expectedDuplicateUpdatedAt,
      expectedGuardTier: preview.expectedGuardTier,
      confirmActiveZoteroDuplicate,
    });
    return formatCliOutput(merged, {
      json,
      renderText: () =>
        `Merged ${merged.deletedDuplicateId} into ${merged.keepId} (moved: ${merged.papersMoved}, combined: ${merged.papersCombined})`,
    });
  }

  if (subcommand === "link") {
    const paperId = getRequiredStringFlag(parsed, "paper", "paper-id");
    const referenceId = getRequiredStringFlag(parsed, "ref", "reference-id");
    const rawRead = getStringFlag(parsed, "read-status");
    const rawVerify = getStringFlag(parsed, "verification-status");
    const linked = await client.reference.link.mutate({
      paperId,
      referenceId,
      inSotaTable: getBooleanFlag(parsed, "in-sota"),
      readStatus: rawRead ? assertEnumValue(rawRead, READ_STATUSES, "--read-status") : undefined,
      verificationStatus: rawVerify
        ? assertEnumValue(rawVerify, VERIFICATION_STATUSES, "--verification-status")
        : undefined,
      citedInSections: getCsvFlag(parsed, "cited-in"),
      relevanceNotes: getStringFlag(parsed, "relevance", "relevance-notes"),
    });
    return formatCliOutput(linked, {
      json,
      renderText: () =>
        `${linked.created ? "Linked" : "Already linked"} reference ${linked.referenceId} to paper ${linked.paperId} (paperRefId: ${linked.id})`,
    });
  }

  if (subcommand === "unlink") {
    const id = getStringFlag(parsed, "id") ?? parsed.positionals[0];
    const paperId = getStringFlag(parsed, "paper", "paper-id");
    const referenceId = getStringFlag(parsed, "ref", "reference-id");

    const result = id
      ? await client.reference.unlink.mutate({ id })
      : paperId && referenceId
        ? await client.reference.unlink.mutate({ paperId, referenceId })
        : (() => {
            throw new CliUsageError(
              "Usage: risetkit ref unlink (--id <paperRefId> | --paper <paperId> --ref <referenceId>)",
            );
          })();

    return formatCliOutput(result, {
      json,
      renderText: () => `Unlinked paperRef ${result.id} (Zotero untouched)`,
    });
  }

  if (subcommand === "sota-set") {
    const paperReferenceId = getStringFlag(parsed, "id", "paper-ref-id") ?? parsed.positionals[0];
    if (!paperReferenceId) {
      throw new CliUsageError("Usage: risetkit ref sota-set <paperRefId> --key <k> --value <v>");
    }
    const key = getRequiredStringFlag(parsed, "key");
    const value = getStringFlag(parsed, "value");
    if (value === undefined) {
      throw new CliUsageError("Missing required flag --value.");
    }
    const expectedUpdatedAt = parseExpectedUpdatedAt(getStringFlag(parsed, "expected-updated-at"));
    const forceFlag = getBooleanFlag(parsed, "force");

    const result = await client.reference.patchSotaField.mutate({
      paperReferenceId,
      key,
      value,
      expectedUpdatedAt: expectedUpdatedAt ?? 0,
      force: expectedUpdatedAt === undefined ? true : Boolean(forceFlag),
    });
    return formatCliOutput(result, {
      json,
      renderText: () => `Updated SOTA cell "${result.key}" on paperRef ${result.id}`,
    });
  }

  if (subcommand === "update") {
    const id = getStringFlag(parsed, "id", "paper-ref-id") ?? parsed.positionals[0];
    if (!id) {
      throw new CliUsageError("Usage: risetkit ref update <paperRefId> [options]");
    }

    const inSotaTable = getBooleanFlag(parsed, "in-sota");
    const rawRead = getStringFlag(parsed, "read-status");
    const rawVerify = getStringFlag(parsed, "verification-status");
    const citedInSections = getCsvFlag(parsed, "cited-in");
    const relevanceNotes = getStringFlag(parsed, "relevance", "relevance-notes");
    const sotaKey = getStringFlag(parsed, "sota-key", "key");
    const sotaValue = getStringFlag(parsed, "sota-value", "value");
    const sotaFieldsJson = getJsonFlag<Record<string, string>>(parsed, "sota-fields-json");
    const expectedUpdatedAt = parseExpectedUpdatedAt(getStringFlag(parsed, "expected-updated-at"));
    const forceFlag = getBooleanFlag(parsed, "force");

    const hasMeta =
      inSotaTable !== undefined ||
      rawRead !== undefined ||
      rawVerify !== undefined ||
      citedInSections !== undefined ||
      relevanceNotes !== undefined;

    const sotaEntries: Array<[string, string]> = [];
    if (sotaFieldsJson) {
      sotaEntries.push(...Object.entries(sotaFieldsJson));
    }
    if (sotaKey !== undefined || sotaValue !== undefined) {
      if (sotaKey === undefined || sotaValue === undefined) {
        throw new CliUsageError("Provide both --sota-key and --sota-value together.");
      }
      sotaEntries.push([sotaKey, sotaValue]);
    }

    if (!hasMeta && sotaEntries.length === 0) {
      throw new CliUsageError("Provide at least one field or SOTA cell to update.");
    }

    let metaResult: unknown;
    let nextExpected = expectedUpdatedAt;
    if (hasMeta) {
      const updated = await client.reference.updatePaperRef.mutate({
        id,
        inSotaTable,
        readStatus: rawRead ? assertEnumValue(rawRead, READ_STATUSES, "--read-status") : undefined,
        verificationStatus: rawVerify
          ? assertEnumValue(rawVerify, VERIFICATION_STATUSES, "--verification-status")
          : undefined,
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
        paperReferenceId: id,
        key,
        value,
        expectedUpdatedAt: nextExpected ?? 0,
        force: nextExpected === undefined ? true : Boolean(forceFlag),
      });
      lastPatch = patched;
      nextExpected = patched.updatedAt.getTime();
    }

    const payload = lastPatch && metaResult ? { paperRef: metaResult, sotaPatch: lastPatch } : (lastPatch ?? metaResult);
    return formatCliOutput(payload, {
      json,
      renderText: () => `Updated paperRef ${id}`,
    });
  }

  throw new CliUsageError(`Unknown ref subcommand "${subcommand}".\n\n${REF_USAGE}`);
}
