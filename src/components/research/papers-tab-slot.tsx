"use client";

import { ArrowRight, FileText } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { formatCountLabel } from "@/components/research/format-helpers";
import type { PaperSummary } from "@/components/research/types";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonCard } from "@/components/ui/skeleton";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

export type PapersTabSlotProps = {
  researchId: string;
  researchSlug: string;
  defaultZoteroCollectionName?: string | null;
};

const PAPER_TYPE_LABELS: Record<string, string> = {
  thesis: "Thesis",
  proposal: "Proposal",
  journal_article: "Journal Article",
  conference_paper: "Conference Paper",
  presentation: "Presentation",
  other: "Other",
};

const PAPER_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  review: "Review",
  submitted: "Submitted",
  published: "Published",
  archived: "Archived",
};

/**
 * Slot component for the Research Workspace `Papers` tab.
 * The integrator can replace this body with `fe-sota`'s `<PapersTab />`.
 */
export function PapersTabSlot({
  researchId,
  researchSlug,
  defaultZoteroCollectionName,
}: PapersTabSlotProps) {
  const [papers, setPapers] = useState<PaperSummary[]>([]);
  const [loadedResearchId, setLoadedResearchId] = useState<string | null>(null);
  const loading = loadedResearchId !== researchId;

  useEffect(() => {
    let active = true;
    void api.paper.list
      .query({ researchId })
      .then((rows) => {
        if (!active) return;
        setPapers(
          rows.map((row) => ({
            id: row.id,
            title: row.title,
            type: row.type,
            status: row.status,
            docUrl: row.docUrl,
            refCount: row.refCount,
            sotaCount: row.sotaCount,
          })),
        );
        setLoadedResearchId(researchId);
      })
      .catch(() => {
        if (active) setLoadedResearchId(researchId);
      });
    return () => {
      active = false;
    };
  }, [researchId]);

  if (loading) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (papers.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={18} strokeWidth={1.75} aria-hidden="true" />}
        title="No papers yet"
        description={
          defaultZoteroCollectionName
            ? `Papers added here will inherit the default Zotero collection "${defaultZoteroCollectionName}".`
            : "Add manuscripts, proposals, or conference papers to track references and SOTA comparisons."
        }
      />
    );
  }

  return (
    <div className="space-y-3">
      {defaultZoteroCollectionName && (
        <p className="font-mono text-[11px] text-text-muted">
          Default Zotero collection: {defaultZoteroCollectionName}
        </p>
      )}
      <ul className="divide-y divide-border-hairline rounded-md border border-border-hairline bg-bg-surface">
        {papers.map((paper) => (
          <li
            key={paper.id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <StatusPill variant="neutral">
                  {PAPER_TYPE_LABELS[paper.type] ?? paper.type}
                </StatusPill>
                <StatusPill variant={paper.status === "published" ? "done" : "neutral"}>
                  {PAPER_STATUS_LABELS[paper.status] ?? paper.status}
                </StatusPill>
              </div>
              <Link
                href={`/research/${researchSlug}/papers/${paper.id}`}
                className="block truncate text-[14px]/[1.3] font-semibold text-text-primary transition-colors hover:text-accent-primary"
              >
                {paper.title}
              </Link>
              <p className="font-mono text-[11px] text-text-muted">
                {formatCountLabel(paper.refCount, "reference")} · {paper.sotaCount} in SOTA
              </p>
            </div>
            <Link
              href={`/research/${researchSlug}/papers/${paper.id}`}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-primary hover:opacity-80"
            >
              <span>Open paper</span>
              <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
