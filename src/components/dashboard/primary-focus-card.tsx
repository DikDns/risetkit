"use client";

import { ArrowRight, ArrowUpRight, Copy, FolderOpen, GitBranch, Star } from "lucide-react";
import Link from "next/link";
import { formatCountLabel, type ResearchStatus } from "@/components/research/format-helpers";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { StatusPill } from "@/components/ui/status-pill";
import { formatOpenProviderLabel, toSafeExternalUrl } from "@/lib/provider-label";

export type DashboardResearchItem = {
  id: string;
  slug: string;
  title: string;
  status: ResearchStatus;
  isPrimaryFocus: boolean;
  keywords: string[];
  abstractExcerpt: string;
  sourceDocUrl: string | null;
  workspacePath: string | null;
  repoPath: string | null;
  zoteroCollectionKey: string | null;
  zoteroCollectionName: string | null;
  artifactCount: number;
  paperCount: number;
  openActionCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type PrimaryFocusCardProps = {
  research: DashboardResearchItem;
  onCopyAgentContext: (researchId: string) => void | Promise<void>;
  copyingContext: boolean;
};

export function PrimaryFocusCard({
  research,
  onCopyAgentContext,
  copyingContext,
}: PrimaryFocusCardProps) {
  const safeDocUrl = toSafeExternalUrl(research.sourceDocUrl);
  const openProviderLabel = formatOpenProviderLabel(research.sourceDocUrl);

  return (
    <section
      aria-labelledby="primary-focus-title"
      className="rounded-md border border-accent-primary/40 bg-bg-surface p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="eyebrow text-accent-primary">PRIMARY FOCUS</span>
            <StatusPill variant="done">Active</StatusPill>
          </div>
          <h2
            id="primary-focus-title"
            className="text-[18px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
          >
            <Link
              href={`/research/${research.slug}`}
              className="transition-colors duration-150 hover:text-accent-primary"
            >
              {research.title}
            </Link>
          </h2>
          <p className="font-mono text-[12px] text-text-muted">{research.slug}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {safeDocUrl && (
            <Button variant="secondary" size="sm" asChild>
              <a href={safeDocUrl} target="_blank" rel="noopener noreferrer">
                <span>{openProviderLabel}</span>
                <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </a>
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={copyingContext}
            onClick={() => void onCopyAgentContext(research.id)}
          >
            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>{copyingContext ? "Copying…" : "Copy Agent Context"}</span>
          </Button>
          <Button variant="primary" size="sm" asChild>
            <Link href={`/research/${research.slug}`}>
              <span>Open Workspace</span>
              <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>

      {research.abstractExcerpt && (
        <p className="mt-3 line-clamp-2 max-w-3xl text-[13px]/[1.5] text-text-muted">
          {research.abstractExcerpt}
        </p>
      )}

      {(research.workspacePath || research.repoPath) && (
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          {research.workspacePath && (
            <div className="inline-flex max-w-full items-center gap-1.5 rounded border border-border-hairline bg-bg-canvas py-1 pr-1 pl-2">
              <FolderOpen size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate font-mono text-[11px] text-text-primary">
                {research.workspacePath}
              </span>
              <CopyButton
                value={research.workspacePath}
                label="Copy workspace path"
                iconOnly
                variant="ghost"
                size="icon"
                className="size-6"
                toastMessage="Workspace path copied"
              />
            </div>
          )}
          {research.repoPath && (
            <div className="inline-flex max-w-full items-center gap-1.5 rounded border border-border-hairline bg-bg-canvas py-1 pr-1 pl-2">
              <GitBranch size={13} strokeWidth={1.75} className="shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate font-mono text-[11px] text-text-primary">
                {research.repoPath}
              </span>
              <CopyButton
                value={research.repoPath}
                label="Copy repository path"
                iconOnly
                variant="ghost"
                size="icon"
                className="size-6"
                toastMessage="Repository path copied"
              />
            </div>
          )}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border-hairline pt-3">
        <p className="font-mono text-[11px] text-text-muted">
          {formatCountLabel(research.artifactCount, "file")} ·{" "}
          {formatCountLabel(research.paperCount, "paper")} ·{" "}
          {formatCountLabel(research.openActionCount, "open action")}
        </p>
        {research.keywords.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {research.keywords.slice(0, 4).map((keyword) => (
              <span
                key={keyword}
                className="rounded border border-border-hairline bg-bg-canvas px-1.5 py-0.5 text-[11px] text-text-muted"
              >
                {keyword}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function NoPrimaryFocusCallout({
  activeResearches,
  onSetPrimaryFocus,
  busyId,
}: {
  activeResearches: readonly DashboardResearchItem[];
  onSetPrimaryFocus: (researchId: string) => void | Promise<void>;
  busyId: string | null;
}) {
  const firstActive = activeResearches[0];
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border-hairline bg-bg-surface px-4 py-3.5">
      <div className="flex items-start gap-2.5">
        <Star size={15} strokeWidth={1.75} className="mt-0.5 shrink-0 text-accent-primary" aria-hidden="true" />
        <div>
          <p className="text-[13px]/[1.35] font-semibold text-text-primary">
            No Primary Focus selected
          </p>
          <p className="text-[12px]/[1.4] text-text-muted">
            Pin one active project here so it stays at the top of your sidebar and acts as the default for local agent commands.
          </p>
        </div>
      </div>
      {firstActive && (
        <Button
          variant="secondary"
          size="sm"
          disabled={busyId !== null}
          onClick={() => void onSetPrimaryFocus(firstActive.id)}
        >
          <Star size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>
            {busyId === firstActive.id ? "Setting…" : `Focus "${firstActive.slug}"`}
          </span>
        </Button>
      )}
    </section>
  );
}
