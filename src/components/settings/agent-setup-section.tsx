"use client";

import { AlertCircle, Terminal } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const noopSubscribe = () => () => {};

function useClientOrigin(): string {
  return useSyncExternalStore(
    noopSubscribe,
    () => window.location.origin,
    () => "http://localhost:3000",
  );
}

export type AgentSetupSectionProps = {
  activeTokenCount: number;
};

export function AgentSetupSection({ activeTokenCount }: AgentSetupSectionProps) {
  const origin = useClientOrigin();
  const [activeClient, setActiveClient] = useState("cli");

  const cliSnippet = [
    `pnpm build:agent`,
    `node dist/agent/cli/index.js config init \\`,
    `  --url "${origin}" \\`,
    `  --token "<YOUR_RISETKIT_TOKEN>"`,
    `node dist/agent/cli/index.js context`,
  ].join("\n");

  const claudeSnippet = JSON.stringify(
    {
      mcpServers: {
        risetkit: {
          command: "node",
          args: ["./dist/agent/mcp/index.js"],
          env: {
            RISETKIT_URL: origin,
            RISETKIT_TOKEN: "<YOUR_RISETKIT_TOKEN>",
          },
        },
      },
    },
    null,
    2,
  );

  const codexSnippet = [
    "[mcp_servers.risetkit]",
    'command = "node"',
    'args = ["./dist/agent/mcp/index.js"]',
    "",
    "[mcp_servers.risetkit.env]",
    `RISETKIT_URL = "${origin}"`,
    'RISETKIT_TOKEN = "<YOUR_RISETKIT_TOKEN>"',
  ].join("\n");

  const antigravitySnippet = JSON.stringify(
    {
      mcpServers: {
        risetkit: {
          command: "node",
          args: ["./dist/agent/mcp/index.js"],
          env: {
            RISETKIT_URL: origin,
            RISETKIT_TOKEN: "<YOUR_RISETKIT_TOKEN>",
          },
        },
      },
    },
    null,
    2,
  );

  const snippets = [
    { id: "cli", label: "CLI", code: cliSnippet },
    { id: "claude", label: "Claude Code", code: claudeSnippet },
    { id: "codex", label: "Codex", code: codexSnippet },
    { id: "agy", label: "Antigravity", code: antigravitySnippet },
  ] as const;

  return (
    <section
      id="agent-bridge"
      className="space-y-4 rounded-md border border-border-hairline bg-bg-surface p-5"
    >
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <Terminal size={15} strokeWidth={1.75} className="text-accent-primary" aria-hidden="true" />
          <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
            Local Agent Setup
          </h2>
        </div>
        <p className="text-[12px]/[1.45] text-text-muted">
          Connect your local coding agent via the standalone CLI or stdio MCP server using an API token above.
        </p>
      </div>

      {activeTokenCount === 0 && (
        <div className="flex items-start gap-2 rounded-md border border-status-pending-border bg-status-pending-fill px-3 py-2.5 text-[12px] text-status-pending-text">
          <AlertCircle size={15} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            Create an active API token in{" "}
            <a href="#api-tokens" className="font-semibold underline underline-offset-2">
              API Token Manager
            </a>{" "}
            above, then replace{" "}
            <code className="font-mono">&lt;YOUR_RISETKIT_TOKEN&gt;</code> below.
          </span>
        </div>
      )}

      <Tabs value={activeClient} onValueChange={setActiveClient}>
        <TabsList variant="segmented">
          {snippets.map((item) => (
            <TabsTrigger key={item.id} value={item.id}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>

        {snippets.map((item) => (
          <TabsContent key={item.id} value={item.id}>
            <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-text-muted">
                  {item.label} configuration
                </span>
                <CopyButton value={item.code} label="Copy snippet" size="sm" />
              </div>
              <pre className="overflow-x-auto font-mono text-[12px]/[1.45] text-text-primary">
                <code>{item.code}</code>
              </pre>
            </div>
          </TabsContent>
        ))}
      </Tabs>
    </section>
  );
}
