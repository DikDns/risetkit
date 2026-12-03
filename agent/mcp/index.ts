#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { formatClientError } from "../client";
import { createRisetKitMcpServer } from "./server";

export async function startMcpStdioServer(): Promise<void> {
  const server = createRisetKitMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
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
  void startMcpStdioServer().catch((error: unknown) => {
    process.stderr.write(`risetkit-mcp error: ${formatClientError(error)}\n`);
    process.exitCode = 1;
  });
}
