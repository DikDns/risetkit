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

const ARTIFACT_TYPES = [
  "drawio",
  "cloud_doc",
  "slides",
  "pdf_folder",
  "repo",
  "link",
  "other",
] as const;

const ARTIFACT_FILTER_TYPES = [...ARTIFACT_TYPES, "all"] as const;

const ARTIFACT_USAGE = [
  "Usage: risetkit artifact <subcommand>",
  "",
  "Subcommands:",
  "  list [--research <slug> | --research-id <id>] [--type all|drawio|cloud_doc|slides|pdf_folder|repo|link|other] [--json]",
  "  upsert [--research <slug> | --research-id <id>] [--id <artifactId>] --label <label> --type <type> --url-or-path <urlOrPath> [--notes <notes>] [--json]",
  "  delete [--research <slug> | --research-id <id>] (<artifactId> | --id <artifactId>) [--json]",
].join("\n");

export async function runArtifactCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return ARTIFACT_USAGE;
  }

  const parsed = parseCliArgs(rest);
  if (getBooleanFlag(parsed, "help")) {
    return ARTIFACT_USAGE;
  }
  const json = Boolean(getBooleanFlag(parsed, "json"));
  const researchId = await resolveResearchId(client, {
    researchId: getStringFlag(parsed, "research-id"),
    slug: getStringFlag(parsed, "research", "slug"),
  });

  if (subcommand === "list") {
    const rawType = getStringFlag(parsed, "type") ?? "all";
    const type = assertEnumValue(rawType, ARTIFACT_FILTER_TYPES, "--type");
    const artifacts = await client.research.listArtifacts.query({ researchId, type });
    return formatCliOutput(artifacts, {
      json,
      renderText: () => {
        if (artifacts.length === 0) return "No artifacts found.";
        return renderLines(
          artifacts.map(
            (artifact) =>
              `- [${artifact.type}] ${artifact.label}: ${artifact.urlOrPath}${artifact.notes ? ` — ${artifact.notes}` : ""} (id: ${artifact.id})`,
          ),
        );
      },
    });
  }

  if (subcommand === "upsert") {
    const label = getRequiredStringFlag(parsed, "label");
    const rawType = getRequiredStringFlag(parsed, "type");
    const type = assertEnumValue(rawType, ARTIFACT_TYPES, "--type");
    const urlOrPath = getRequiredStringFlag(parsed, "url-or-path", "url", "path");
    const notes = getStringFlag(parsed, "notes");
    const id = getStringFlag(parsed, "id");

    const result = await client.research.upsertArtifact.mutate({
      researchId,
      artifact: {
        id,
        label,
        type,
        urlOrPath,
        notes,
      },
    });
    return formatCliOutput(result, {
      json,
      renderText: () => `Saved artifact "${result.artifact.label}" (id: ${result.artifact.id})`,
    });
  }

  if (subcommand === "delete") {
    const artifactId = getStringFlag(parsed, "id", "artifact-id") ?? parsed.positionals[0];
    if (!artifactId) {
      throw new CliUsageError("Usage: risetkit artifact delete [--research <slug>] <artifactId>");
    }
    const result = await client.research.deleteArtifact.mutate({
      researchId,
      artifactId,
    });
    return formatCliOutput(result, {
      json,
      renderText: () => `Deleted artifact ${result.artifactId}`,
    });
  }

  throw new CliUsageError(`Unknown artifact subcommand "${subcommand}".\n\n${ARTIFACT_USAGE}`);
}
