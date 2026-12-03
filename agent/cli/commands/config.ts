import { loadAgentConfig, maskToken, resolveConfigPath, saveAgentConfig } from "../../config";
import { formatCliOutput } from "../../format";
import {
  CliUsageError,
  getBooleanFlag,
  getRequiredStringFlag,
  getStringFlag,
  parseCliArgs,
} from "../args";

const CONFIG_USAGE = [
  "Usage: risetkit config <subcommand>",
  "",
  "Subcommands:",
  "  init --url <url> --token <token> [--config-path <path>] [--json]",
  "  show [--config-path <path>] [--json]",
].join("\n");

export async function runConfigCommand(argv: readonly string[]): Promise<string> {
  const [subcommand, ...rest] = argv;
  if (!subcommand || subcommand === "--help" || subcommand === "-h") {
    return CONFIG_USAGE;
  }

  const parsed = parseCliArgs(rest);
  const json = Boolean(getBooleanFlag(parsed, "json"));
  const configPath = getStringFlag(parsed, "config-path");

  if (subcommand === "init") {
    const url = getRequiredStringFlag(parsed, "url");
    const token = getRequiredStringFlag(parsed, "token");
    const saved = saveAgentConfig({ url, token, configPath });
    return formatCliOutput(saved, {
      json,
      renderText: () =>
        `Saved RisetKit config to ${saved.configPath}\nURL: ${saved.url}\nToken: ${saved.tokenPrefix}`,
    });
  }

  if (subcommand === "show") {
    const config = loadAgentConfig({ configPath });
    const summary = {
      url: config.url,
      tokenPrefix: maskToken(config.token),
      source: config.source,
      configPath: config.configPath || resolveConfigPath(),
    };
    return formatCliOutput(summary, {
      json,
      renderText: () =>
        `URL: ${summary.url}\nToken: ${summary.tokenPrefix}\nSource: ${summary.source}\nPath: ${summary.configPath}`,
    });
  }

  throw new CliUsageError(`Unknown config subcommand "${subcommand}".\n\n${CONFIG_USAGE}`);
}
