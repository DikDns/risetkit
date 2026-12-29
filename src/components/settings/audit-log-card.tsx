"use client";

import { History } from "lucide-react";
import { formatTimestamp } from "@/components/sota/sota-types";
import { StatusPill } from "@/components/ui/status-pill";
import type { api } from "@/trpc/client";

export type AuditLogItem = Awaited<ReturnType<typeof api.security.listAuditLogs.query>>[number];

const ACTOR_LABELS: Record<AuditLogItem["actorType"], string> = {
  web_session: "Web session",
  api_token: "API token",
  anonymous: "Anonymous",
};

const ACTION_LABELS: Record<string, string> = {
  login_success: "Signed in",
  login_failed: "Failed sign-in",
  login_rate_limited: "Sign-in rate limited",
  session_locked: "Session locked",
  password_changed: "Password changed",
  token_created: "Created API token",
  token_rotated: "Rotated API token",
  token_revoked: "Revoked API token",
  agent_mutation: "Agent update",
};

export type AuditLogCardProps = {
  logs: readonly AuditLogItem[];
};

export function AuditLogCard({ logs }: AuditLogCardProps) {
  return (
    <section
      id="audit-log"
      className="space-y-4 py-5"
    >
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History size={15} strokeWidth={1.75} className="text-text-muted" aria-hidden="true" />
            <h2 className="text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
              Access Audit Log
            </h2>
          </div>
          <span className="font-mono text-[11px] text-text-muted tabular-nums">
            {logs.length} {logs.length === 1 ? "event" : "events"} (max 500)
          </span>
        </div>
        <p className="text-[12px]/[1.45] text-text-muted">
          Recent sign-in events, lockouts, token lifecycle changes, and API token activity.
        </p>
      </div>

      {logs.length === 0 ? (
        <p className="rounded-md border border-border-hairline bg-bg-canvas px-4 py-3 text-[12px] text-text-muted">
          No access events recorded yet.
        </p>
      ) : (
        <div className="max-h-96 overflow-auto rounded-md border border-border-hairline">
          <table className="w-full min-w-[600px] border-collapse text-left text-[12px]">
            <thead className="sticky top-0 z-10 bg-bg-canvas">
              <tr className="border-b border-border-hairline text-text-muted">
                <th className="px-3 py-2 font-medium">Actor</th>
                <th className="px-3 py-2 font-medium">Action</th>
                <th className="px-3 py-2 font-medium">Target</th>
                <th className="px-3 py-2 font-medium">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-hairline">
              {logs.map((entry) => (
                <tr key={entry.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_36px]">
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusPill
                        variant={entry.actorType === "api_token" ? "accent" : "neutral"}
                      >
                        {ACTOR_LABELS[entry.actorType]}
                      </StatusPill>
                      {entry.tokenPrefix && (
                        <span className="font-mono text-[11px] text-text-muted">
                          {entry.tokenPrefix}…
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-text-primary">
                    {ACTION_LABELS[entry.action] ?? entry.action}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-text-muted">
                    {entry.target ?? "—"}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-text-muted tabular-nums">
                    {formatTimestamp(entry.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
