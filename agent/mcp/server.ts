import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createRisetKitClient, type RisetKitClient } from "../client";
import { registerAdvisingTools } from "./tools/advising";
import { registerContextTools } from "./tools/context";
import { registerPaperTools } from "./tools/paper";
import { registerReferenceTools } from "./tools/reference";
import { registerResearchTools } from "./tools/research";
import { registerZoteroTools } from "./tools/zotero";

export const MCP_SERVER_INFO = {
  name: "risetkit-mcp",
  version: "0.1.0",
} as const;

export function createRisetKitMcpServer(providedClient?: RisetKitClient): McpServer {
  let cachedClient: RisetKitClient | undefined = providedClient;
  const getClient = () => {
    cachedClient ??= createRisetKitClient();
    return cachedClient;
  };

  const server = new McpServer(MCP_SERVER_INFO);
  registerContextTools(server, getClient);
  registerResearchTools(server, getClient);
  registerPaperTools(server, getClient);
  registerReferenceTools(server, getClient);
  registerZoteroTools(server, getClient);
  registerAdvisingTools(server, getClient);

  return server;
}
