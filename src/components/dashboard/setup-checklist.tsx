"use client";

import { CheckCircle2, Circle, Clock, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/research/format-helpers";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type SetupChecklistProps = {
  researchCount: number;
  zoteroConnected: boolean;
  activeTokenCount: number;
  anyTokenUsed: boolean;
  onDismissed: () => void;
  onCreateResearch: () => void;
};

export function SetupChecklist({
  researchCount,
  zoteroConnected,
  activeTokenCount,
  anyTokenUsed,
  onDismissed,
  onCreateResearch,
}: SetupChecklistProps) {
  const [dismissing, setDismissing] = useState(false);

  const step1Done = researchCount >= 1;
  const step2Done = zoteroConnected;
  const step3State: "done" | "in_progress" | "pending" = anyTokenUsed
    ? "done"
    : activeTokenCount > 0
      ? "in_progress"
      : "pending";
  const completedCount = Number(step1Done) + Number(step2Done) + Number(step3State === "done");

  async function handleDismiss() {
    if (dismissing) return;
    setDismissing(true);
    try {
      await api.security.setOnboardingDismissed.mutate({ dismissed: true });
      onDismissed();
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not dismiss checklist."));
    } finally {
      setDismissing(false);
    }
  }

  return (
    <section
      aria-labelledby="setup-checklist-heading"
      className="border-b border-border-rule bg-bg-frame px-4 py-3.5 sm:px-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2
            id="setup-checklist-heading"
            className="text-[13px] font-semibold text-text-primary"
          >
            Workspace setup
          </h2>
          <span className="rounded-[3px] border border-border-rule bg-bg-workplane px-1.5 py-0.5 text-[11.5px] font-medium tabular-nums text-text-muted">
            {completedCount}/3 done
          </span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={dismissing}
          onClick={() => void handleDismiss()}
        >
          <X size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>{dismissing ? "Dismissing…" : "Dismiss"}</span>
        </Button>
      </div>

      <ol className="mt-3 grid grid-cols-1 gap-px overflow-hidden rounded border border-border-rule bg-border-rule md:grid-cols-3">
        <li className="flex flex-col justify-between gap-2.5 bg-bg-workplane p-3.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-muted">
                {step1Done ? (
                  <CheckCircle2
                    size={14}
                    strokeWidth={1.75}
                    className="text-status-done-text"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Create first research
              </span>
              <StatusPill variant={step1Done ? "done" : "neutral"}>
                {step1Done ? "Done" : "Pending"}
              </StatusPill>
            </div>
            <p className="text-[12.5px]/[1.45] text-text-muted">
              Organize manuscripts, SOTA matrices, and advising notes.
            </p>
          </div>
          <div>
            {step1Done ? (
              <span className="text-[12px] font-medium text-status-done-text">Project created</span>
            ) : (
              <Button variant="secondary" size="sm" onClick={onCreateResearch}>
                New Research
              </Button>
            )}
          </div>
        </li>

        <li className="flex flex-col justify-between gap-2.5 bg-bg-workplane p-3.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-muted">
                {step2Done ? (
                  <CheckCircle2
                    size={14}
                    strokeWidth={1.75}
                    className="text-status-done-text"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Connect Zotero
              </span>
              <StatusPill variant={step2Done ? "done" : "neutral"}>
                {step2Done ? "Done" : "Pending"}
              </StatusPill>
            </div>
            <p className="text-[12.5px]/[1.45] text-text-muted">
              Sync collections, metadata, and citation keys with your shared library.
            </p>
          </div>
          <div>
            <Link
              href="/settings#zotero"
              className="text-[12.5px] font-medium text-accent-primary hover:underline"
            >
              {step2Done ? "Manage Zotero" : "Connect in Settings"}
            </Link>
          </div>
        </li>

        <li className="flex flex-col justify-between gap-2.5 bg-bg-workplane p-3.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-muted">
                {step3State === "done" ? (
                  <CheckCircle2
                    size={14}
                    strokeWidth={1.75}
                    className="text-status-done-text"
                    aria-hidden="true"
                  />
                ) : step3State === "in_progress" ? (
                  <Clock
                    size={14}
                    strokeWidth={1.75}
                    className="text-status-pending-text"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Connect Local Agent
              </span>
              <StatusPill
                variant={
                  step3State === "done"
                    ? "done"
                    : step3State === "in_progress"
                      ? "pending"
                      : "neutral"
                }
              >
                {step3State === "done"
                  ? "Done"
                  : step3State === "in_progress"
                    ? "In progress"
                    : "Pending"}
              </StatusPill>
            </div>
            {step3State === "in_progress" ? (
              <p className="text-[12.5px]/[1.45] text-status-pending-text">
                Token created. Run{" "}
                <code className="rounded border border-border-rule bg-bg-frame px-1 py-0.5 font-mono text-[11.5px] text-text-primary">
                  risetkit context
                </code>{" "}
                locally to verify.
              </p>
            ) : step3State === "done" ? (
              <p className="text-[12.5px]/[1.45] text-text-muted">
                Local CLI/MCP agent verified and connected to your workspace.
              </p>
            ) : (
              <p className="text-[12.5px]/[1.45] text-text-muted">
                Create an API token and link your local CLI or MCP client.
              </p>
            )}
          </div>
          <div>
            <Link
              href="/settings#agent-bridge"
              className="text-[12.5px] font-medium text-accent-primary hover:underline"
            >
              {step3State === "done" ? "View setup" : "Configure Agent Bridge"}
            </Link>
          </div>
        </li>
      </ol>
    </section>
  );
}
