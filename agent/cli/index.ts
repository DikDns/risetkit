#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRisetKitClient, formatClientError } from "../client";
import { CliUsageError } from "./args";
import { runActionCommand } from "./commands/action";
import { runAdvisingCommand } from "./commands/advising";
import { runArtifactCommand } from "./commands/artifact";
import { runConfigCommand } from "./commands/config";
import { runContextCommand } from "./commands/context";
import { runPaperCommand } from "./commands/paper";
import { runRefCommand } from "./commands/ref";
import { runResearchCommand } from "./commands/research";
import { runZoteroCommand } from "./commands/zotero";

const ROOT_HELP = [
  "RisetKit CLI — local research workspace bridge",
  "",
  "Usage: risetkit <command> [subcommand] [options]",
  "",
  "Commands:",
  "  config      Configure local RISETKIT_URL and API token",
  "  context     Print the concise Agent Context bundle",
  "  research    Manage research projects (list, get, create, update, upsert, focus, defer, archive)",
  "  artifact    Manage project files & artifacts (list, upsert, delete)",
  "  paper       Manage papers and SOTA definitions (list, get, create, update, upsert, set-proposed-row, update-sota-columns)",
  "  ref         Manage references & SOTA cells (list, search, upsert, merge, link, unlink, update, sota-set, sync-zotero)",
  "  zotero      Sync collections and push references (collections, sync, push)",
  "  advising    Manage advising meeting notes (list, add, update)",
  "  action      Manage research action items (list, add, status, done)",
  "",
  "Global flags:",
  "  --json      Output machine-readable JSON",
  "  --help, -h  Show command help",
].join("\n");

export async function runCli(argv: readonly string[]): Promise<string> {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h" || command === "help") {
    return ROOT_HELP;
  }

  if (command === "config") {
    return runConfigCommand(rest);
  }

  const client = createRisetKitClient();
  switch (command) {
    case "context":
      return runContextCommand(client, rest);
    case "research":
      return runResearchCommand(client, rest);
    case "artifact":
      return runArtifactCommand(client, rest);
    case "paper":
      return runPaperCommand(client, rest);
    case "ref":
      return runRefCommand(client, rest);
    case "zotero":
      return runZoteroCommand(client, rest);
    case "advising":
      return runAdvisingCommand(client, rest);
    case "action":
      return runActionCommand(client, rest);
    default:
      throw new CliUsageError(`Unknown command "${command}".\n\n${ROOT_HELP}`);
  }
}

async function main() {
  try {
    const output = await runCli(process.argv.slice(2));
    if (output.length > 0) {
      process.stdout.write(`${output}\n`);
    }
  } catch (error) {
    process.stderr.write(`Error: ${formatClientError(error)}\n`);
    process.exitCode = error instanceof CliUsageError ? 2 : 1;
  }
}

function isDirectExecution(): boolean {
  if (typeof process.argv[1] !== "string") return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isDirectExecution()) {
  void main();
}
