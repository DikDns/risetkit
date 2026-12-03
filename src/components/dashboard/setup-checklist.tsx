"use client";

import { ArrowRight, CheckCircle2, Circle, Clock, X } from "lucide-react";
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
      className="rounded-md border border-border-hairline bg-bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <p className="eyebrow text-accent-primary">Workspace Setup</p>
          <span className="font-mono text-[11px] text-text-muted">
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

      <h2
        id="setup-checklist-heading"
        className="mt-1.5 text-[15px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
      >
        Get your workspace ready
      </h2>

      <ol className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
        <li className="flex flex-col justify-between gap-3 rounded-md border border-border-hairline bg-bg-canvas p-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-muted">
                {step1Done ? (
                  <CheckCircle2 size={14} strokeWidth={1.75} className="text-status-done-text" aria-hidden="true" />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Step 1
              </span>
              <StatusPill variant={step1Done ? "done" : "neutral"}>
                {step1Done ? "Done" : "Pending"}
              </StatusPill>
            </div>
            <p className="text-[13px]/[1.35] font-semibold text-text-primary">
              Create your first research project
            </p>
            <p className="text-[12px]/[1.4] text-text-muted">
              Track files, manuscripts, SOTA tables, and advising notes in one place.
            </p>
          </div>
          <div>
            {step1Done ? (
              <span className="text-[12px] text-status-done-text">Project created</span>
            ) : (
              <Button variant="secondary" size="sm" onClick={onCreateResearch}>
                New research
                <ArrowRight size={12} strokeWidth={1.75} aria-hidden="true" />
              </Button>
            )}
          </div>
        </li>

        <li className="flex flex-col justify-between gap-3 rounded-md border border-border-hairline bg-bg-canvas p-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-muted">
                {step2Done ? (
                  <CheckCircle2 size={14} strokeWidth={1.75} className="text-status-done-text" aria-hidden="true" />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Step 2
              </span>
              <StatusPill variant={step2Done ? "done" : "neutral"}>
                {step2Done ? "Done" : "Pending"}
              </StatusPill>
            </div>
            <p className="text-[13px]/[1.35] font-semibold text-text-primary">
              Connect Zotero
            </p>
            <p className="text-[12px]/[1.4] text-text-muted">
              Sync collections, metadata, and citation keys with your shared library.
            </p>
          </div>
          <div>
            <Link
              href="/settings#zotero"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-primary transition-opacity duration-150 hover:opacity-80"
            >
              <span>{step2Done ? "Manage Zotero" : "Connect in Settings"}</span>
              <ArrowRight size={12} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </li>

        <li className="flex flex-col justify-between gap-3 rounded-md border border-border-hairline bg-bg-canvas p-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-text-muted">
                {step3State === "done" ? (
                  <CheckCircle2 size={14} strokeWidth={1.75} className="text-status-done-text" aria-hidden="true" />
                ) : step3State === "in_progress" ? (
                  <Clock size={14} strokeWidth={1.75} className="text-status-pending-text" aria-hidden="true" />
                ) : (
                  <Circle size={14} strokeWidth={1.75} aria-hidden="true" />
                )}
                Step 3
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
            <p className="text-[13px]/[1.35] font-semibold text-text-primary">
              Connect Local Agent
            </p>
            {step3State === "in_progress" ? (
              <p className="text-[12px]/[1.4] text-status-pending-text">
                Token created · Run{" "}
                <code className="rounded border border-border-hairline bg-bg-surface px-1 py-0.5 font-mono text-[11px] text-text-primary">
                  risetkit context
                </code>{" "}
                locally to verify
              </p>
            ) : step3State === "done" ? (
              <p className="text-[12px]/[1.4] text-text-muted">
                Local CLI/MCP agent verified and connected to your workspace.
              </p>
            ) : (
              <p className="text-[12px]/[1.4] text-text-muted">
                Create an API token and connect your local CLI or MCP assistant.
              </p>
            )}
          </div>
          <div>
            <Link
              href="/settings#agent-bridge"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-primary transition-opacity duration-150 hover:opacity-80"
            >
              <span>{step3State === "done" ? "View setup" : "Configure Agent Bridge"}</span>
              <ArrowRight size={12} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </div>
        </li>
      </ol>
    </section>
  );
}
