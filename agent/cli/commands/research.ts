import type { RisetKitClient } from "../../client";
import { formatCliOutput, renderLines } from "../../format";
import {
  assertEnumValue,
  CliUsageError,
  getBooleanFlag,
  getCsvFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

const RESEARCH_STATUSES = ["active", "deferred", "completed", "archived"] as const;
const LIST_STATUSES = ["active", "deferred", "completed", "archived", "all"] as const;

const BOOLEAN_FLAGS = new Set(["primary", "off", "unset"]);

const RESEARCH_USAGE = [
  "Usage: risetkit research <subcommand>",
  "",
  "Subcommands:",
  "  list [--status active|deferred|completed|archived|all] [--search <query>] [--json]",
  "  get <slug> [--json]",
  "  create --title <title> --slug <slug> [--abstract <text>] [--keywords k1,k2] [--status <status>] [--primary] [--source-doc-url <url>] [--workspace-path <path>] [--repo-path <path>] [--zotero-collection-key <key>] [--zotero-collection-name <name>] [--json]",
  "  update (<id-or-slug> | --id <id> | --slug <slug>) [--title <title>] [--new-slug <slug>] [--abstract <text>] [--keywords k1,k2] [--status <status>] [--primary | --no-primary] [--source-doc-url <url>] [--workspace-path <path>] [--repo-path <path>] [--zotero-collection-key <key>] [--zotero-collection-name <name>] [--json]",
  "  upsert --slug <slug> [--id <id>] [--title <title>] [...] [--json]",
  "  focus <id-or-slug> [--off] [--json]",
  "  set-primary <id-or-slug> [--off] [--json]",
  "  defer <id-or-slug> [--json]",
  "  archive <id-or-slug> [--json]",
].join("\n");

async function resolveTargetResearchId(
  client: RisetKitClient,
  idOrSlug: string | undefined,
  explicitId?: string,
  explicitSlug?: string,
): Promise<string> {
  if (explicitId) return explicitId;
  const candidate = explicitSlug ?? idOrSlug;
  if (!candidate) {
    throw new CliUsageError("Provide a research ID or slug (or --id / --slug).");
  }
  try {
    const bySlug = await client.research.getBySlug.query({ slug: candidate });
    return bySlug.id;
  } catch {
    return candidate;
  }
}

export async function runResearchCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return RESEARCH_USAGE;
  }

  const parsed = parseCliArgs(rest, BOOLEAN_FLAGS);
  if (getBooleanFlag(parsed, "help")) {
    return RESEARCH_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));

  if (subcommand === "list") {
    const rawStatus = getStringFlag(parsed, "status") ?? "all";
    const status = assertEnumValue(rawStatus, LIST_STATUSES, "--status");
    const search = getStringFlag(parsed, "search");
    const result = await client.research.list.query({ status, search });
    return formatCliOutput(result, {
      json,
      renderText: () => {
        if (result.items.length === 0) return "No research projects found.";
        return renderLines(
          result.items.map((item) => {
            const focus = item.isPrimaryFocus ? " [PRIMARY]" : "";
            return `- ${item.slug} (${item.status}${focus}) — ${item.title} [${item.paperCount} papers, ${item.openActionCount} open actions] (id: ${item.id})`;
          }),
        );
      },
    });
  }

  if (subcommand === "get") {
    const slug = getStringFlag(parsed, "slug") ?? parsed.positionals[0];
    if (!slug) throw new CliUsageError("Usage: risetkit research get <slug>");
    const research = await client.research.getBySlug.query({ slug });
    return formatCliOutput(research, {
      json,
      renderText: () =>
        renderLines([
          `${research.title} (${research.slug})`,
          `ID: ${research.id}`,
          `Status: ${research.status}${research.isPrimaryFocus ? " · Primary Focus" : ""}`,
          `Keywords: ${research.keywords.length > 0 ? research.keywords.join(", ") : "—"}`,
          `Papers: ${research.paperCount} · Artifacts: ${research.artifactCount} · Open Actions: ${research.openActionCount}`,
          ...(research.sourceDocUrl ? [`Source Doc: ${research.sourceDocUrl}`] : []),
          ...(research.workspacePath ? [`Workspace: ${research.workspacePath}`] : []),
          ...(research.repoPath ? [`Repo: ${research.repoPath}`] : []),
          ...(research.zoteroCollectionKey
            ? [`Zotero Collection: ${research.zoteroCollectionName ?? ""} (${research.zoteroCollectionKey})`.trim()]
            : []),
        ]),
    });
  }

  if (subcommand === "create") {
    const title = getRequiredStringFlag(parsed, "title");
    const slug = getRequiredStringFlag(parsed, "slug");
    const rawStatus = getStringFlag(parsed, "status");
    const status = rawStatus ? assertEnumValue(rawStatus, RESEARCH_STATUSES, "--status") : undefined;
    const created = await client.research.create.mutate({
      title,
      slug,
      abstract: getStringFlag(parsed, "abstract"),
      keywords: getCsvFlag(parsed, "keywords"),
      status,
      isPrimaryFocus: getBooleanFlag(parsed, "primary"),
      sourceDocUrl: getStringFlag(parsed, "source-doc-url"),
      workspacePath: getStringFlag(parsed, "workspace-path"),
      repoPath: getStringFlag(parsed, "repo-path"),
      zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
      zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
    });
    return formatCliOutput(created, {
      json,
      renderText: () => `Created research ${created.slug} (id: ${created.id})`,
    });
  }

  if (subcommand === "update") {
    const id = await resolveTargetResearchId(
      client,
      parsed.positionals[0],
      getStringFlag(parsed, "id"),
      getStringFlag(parsed, "slug"),
    );
    const rawStatus = getStringFlag(parsed, "status");
    const status = rawStatus ? assertEnumValue(rawStatus, RESEARCH_STATUSES, "--status") : undefined;
    const updated = await client.research.update.mutate({
      id,
      title: getStringFlag(parsed, "title"),
      slug: getStringFlag(parsed, "new-slug"),
      abstract: getStringFlag(parsed, "abstract"),
      keywords: getCsvFlag(parsed, "keywords"),
      status,
      isPrimaryFocus: getBooleanFlag(parsed, "primary"),
      sourceDocUrl: getStringFlag(parsed, "source-doc-url"),
      workspacePath: getStringFlag(parsed, "workspace-path"),
      repoPath: getStringFlag(parsed, "repo-path"),
      zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
      zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
    });
    return formatCliOutput(updated, {
      json,
      renderText: () => `Updated research ${updated.slug} (id: ${updated.id})`,
    });
  }

  if (subcommand === "upsert") {
    const explicitId = getStringFlag(parsed, "id");
    const slug = getStringFlag(parsed, "slug");
    const rawStatus = getStringFlag(parsed, "status");
    const status = rawStatus ? assertEnumValue(rawStatus, RESEARCH_STATUSES, "--status") : undefined;

    let existingId = explicitId;
    if (!existingId && slug) {
      try {
        const found = await client.research.getBySlug.query({ slug });
        existingId = found.id;
      } catch {
        existingId = undefined;
      }
    }

    if (existingId) {
      const updated = await client.research.update.mutate({
        id: existingId,
        title: getStringFlag(parsed, "title"),
        slug: getStringFlag(parsed, "new-slug") ?? (explicitId ? slug : undefined),
        abstract: getStringFlag(parsed, "abstract"),
        keywords: getCsvFlag(parsed, "keywords"),
        status,
        isPrimaryFocus: getBooleanFlag(parsed, "primary"),
        sourceDocUrl: getStringFlag(parsed, "source-doc-url"),
        workspacePath: getStringFlag(parsed, "workspace-path"),
        repoPath: getStringFlag(parsed, "repo-path"),
        zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
        zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
      });
      return formatCliOutput(updated, {
        json,
        renderText: () => `Updated research ${updated.slug} (id: ${updated.id})`,
      });
    }

    const title = getRequiredStringFlag(parsed, "title");
    const requiredSlug = getRequiredStringFlag(parsed, "slug");
    const created = await client.research.create.mutate({
      title,
      slug: requiredSlug,
      abstract: getStringFlag(parsed, "abstract"),
      keywords: getCsvFlag(parsed, "keywords"),
      status,
      isPrimaryFocus: getBooleanFlag(parsed, "primary"),
      sourceDocUrl: getStringFlag(parsed, "source-doc-url"),
      workspacePath: getStringFlag(parsed, "workspace-path"),
      repoPath: getStringFlag(parsed, "repo-path"),
      zoteroCollectionKey: getStringFlag(parsed, "zotero-collection-key"),
      zoteroCollectionName: getStringFlag(parsed, "zotero-collection-name"),
    });
    return formatCliOutput(created, {
      json,
      renderText: () => `Created research ${created.slug} (id: ${created.id})`,
    });
  }

  if (subcommand === "focus" || subcommand === "set-primary") {
    const id = await resolveTargetResearchId(
      client,
      parsed.positionals[0],
      getStringFlag(parsed, "id"),
      getStringFlag(parsed, "slug"),
    );
    const turnOff = Boolean(getBooleanFlag(parsed, "off", "unset"));
    const updated = await client.research.setPrimaryFocus.mutate({
      id,
      isPrimaryFocus: !turnOff,
    });
    return formatCliOutput(updated, {
      json,
      renderText: () =>
        updated.isPrimaryFocus
          ? `Primary focus set to ${updated.slug} (id: ${updated.id})`
          : `Cleared primary focus on ${updated.slug} (id: ${updated.id})`,
    });
  }

  if (subcommand === "defer" || subcommand === "archive") {
    const id = await resolveTargetResearchId(
      client,
      parsed.positionals[0],
      getStringFlag(parsed, "id"),
      getStringFlag(parsed, "slug"),
    );
    const targetStatus = subcommand === "defer" ? "deferred" : "archived";
    const updated = await client.research.update.mutate({
      id,
      status: targetStatus,
    });
    return formatCliOutput(updated, {
      json,
      renderText: () => `Marked research ${updated.slug} as ${updated.status} (id: ${updated.id})`,
    });
  }

  throw new CliUsageError(`Unknown research subcommand "${subcommand}".\n\n${RESEARCH_USAGE}`);
}
