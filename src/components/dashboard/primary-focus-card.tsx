"use client";

import { ArrowUpRight, Copy, FolderOpen, GitBranch, Star } from "lucide-react";
import Link from "next/link";
import { type ResearchStatus } from "@/components/research/format-helpers";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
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
      className="grid grid-cols-1 border-b border-border-rule bg-bg-workplane lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,0.9fr)]"
    >
      <div className="min-w-0 border-b border-border-rule px-4 py-5 sm:px-6 lg:border-r lg:border-b-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-accent-primary">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent-primary" />
            Primary focus
          </span>
          <span className="font-mono text-[12px] text-text-muted">{research.slug}</span>
        </div>

        <h2
          id="primary-focus-title"
          className="mt-2 text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary"
        >
          <Link
            href={`/research/${research.slug}`}
            className="transition-colors hover:text-accent-primary"
          >
            {research.title}
          </Link>
        </h2>

        {research.abstractExcerpt && (
          <p className="mt-2 line-clamp-3 max-w-[72ch] text-[13.5px]/[1.55] text-text-muted">
            {research.abstractExcerpt}
          </p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" asChild>
            <Link href={`/research/${research.slug}`}>Open Workspace</Link>
          </Button>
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
        </div>
      </div>

      <div className="flex min-w-0 flex-col justify-between gap-4 bg-bg-workplane-subtle px-4 py-5 sm:px-6">
        <div className="grid grid-cols-3 gap-3 border-b border-border-rule pb-3.5">
          <div>
            <p className="text-[12px] text-text-muted">Papers</p>
            <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-text-primary">
              {research.paperCount}
            </p>
          </div>
          <div>
            <p className="text-[12px] text-text-muted">Open actions</p>
            <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-text-primary">
              {research.openActionCount}
            </p>
          </div>
          <div>
            <p className="text-[12px] text-text-muted">Artifacts</p>
            <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-text-primary">
              {research.artifactCount}
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="text-text-muted">Zotero collection</span>
            <span className="truncate font-medium text-text-primary">
              {research.zoteroCollectionName ??
                (research.zoteroCollectionKey ? research.zoteroCollectionKey : "Unlinked")}
            </span>
          </div>

          {research.workspacePath && (
            <div className="flex items-center justify-between gap-1.5 rounded border border-border-rule bg-bg-workplane py-1 pr-1 pl-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <FolderOpen
                  size={13}
                  strokeWidth={1.75}
                  className="shrink-0 text-text-muted"
                  aria-hidden="true"
                />
                <span className="truncate font-mono text-[11.5px] text-text-primary">
                  {research.workspacePath}
                </span>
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
            <div className="flex items-center justify-between gap-1.5 rounded border border-border-rule bg-bg-workplane py-1 pr-1 pl-2">
              <span className="flex min-w-0 items-center gap-1.5">
                <GitBranch
                  size={13}
                  strokeWidth={1.75}
                  className="shrink-0 text-text-muted"
                  aria-hidden="true"
                />
                <span className="truncate font-mono text-[11.5px] text-text-primary">
                  {research.repoPath}
                </span>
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

          {research.keywords.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {research.keywords.slice(0, 5).map((keyword) => (
                <span
                  key={keyword}
                  className="rounded-[3px] border border-border-rule bg-bg-workplane px-1.5 py-0.5 text-[11.5px] text-text-muted"
                >
                  {keyword}
                </span>
              ))}
            </div>
          )}
        </div>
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
    <section className="flex flex-wrap items-center justify-between gap-3 border-b border-border-rule bg-bg-workplane-subtle px-4 py-3.5 sm:px-6">
      <div className="flex items-start gap-2.5">
        <Star
          size={15}
          strokeWidth={1.75}
          className="mt-0.5 shrink-0 text-accent-primary"
          aria-hidden="true"
        />
        <div>
          <p className="text-[13px]/[1.35] font-semibold text-text-primary">
            No Primary Focus selected
          </p>
          <p className="text-[12.5px]/[1.45] text-text-muted">
            Pin one active project so local agent commands default to it.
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
