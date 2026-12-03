import type { RisetKitClient } from "../../client";
import { formatCliOutput } from "../../format";
import { getBooleanFlag, getStringFlag, parseCliArgs } from "../args";

const CONTEXT_USAGE = [
  "Usage: risetkit context [--slug <slug> | --research <slug> | --research-id <id>] [--json | --md]",
].join("\n");

export async function runContextCommand(
  client: RisetKitClient,
  argv: readonly string[],
): Promise<string> {
  const parsed = parseCliArgs(argv);
  if (getBooleanFlag(parsed, "help")) {
    return CONTEXT_USAGE;
  }

  const slug = getStringFlag(parsed, "slug", "research") ?? parsed.positionals[0];
  const researchId = getStringFlag(parsed, "research-id");
  const json = Boolean(getBooleanFlag(parsed, "json"));

  const bundle = await client.research.getContextBundle.query(
    slug || researchId ? { slug, researchId } : undefined,
  );

  return formatCliOutput(bundle, {
    json,
    renderText: () => bundle.markdown,
  });
}
