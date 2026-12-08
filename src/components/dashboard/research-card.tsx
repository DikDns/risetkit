"use client";

import { Copy, MoreHorizontal, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DashboardResearchItem } from "@/components/dashboard/primary-focus-card";
import {
  RESEARCH_STATUS_LABELS,
  RESEARCH_STATUS_VARIANTS,
} from "@/components/research/format-helpers";
import { StatusPill } from "@/components/ui/status-pill";

export type ResearchCardProps = {
  research: DashboardResearchItem;
  onTogglePrimaryFocus: (research: DashboardResearchItem) => void | Promise<void>;
  onCopyAgentContext: (researchId: string) => void | Promise<void>;
  onRequestDelete: (research: DashboardResearchItem) => void;
  busy?: boolean;
};

function RowActionMenu({
  research,
  busy,
  onTogglePrimaryFocus,
  onCopyAgentContext,
  onRequestDelete,
}: ResearchCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <div ref={menuRef} className="relative inline-block">
      <button
        type="button"
        aria-label={`Actions for ${research.title}`}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        disabled={busy}
        onClick={() => setMenuOpen((prev) => !prev)}
        className="grid size-7 place-items-center rounded text-text-muted transition-colors hover:bg-bg-frame-hover hover:text-text-primary disabled:opacity-50"
      >
        <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute top-8 right-0 z-20 w-48 rounded border border-border-rule-strong bg-bg-workplane p-1"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void onTogglePrimaryFocus(research);
            }}
            className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12.5px] text-text-primary transition-colors hover:bg-bg-frame"
          >
            <Star size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>
              {research.isPrimaryFocus ? "Remove Primary Focus" : "Set as Primary Focus"}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              void onCopyAgentContext(research.id);
            }}
            className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12.5px] text-text-primary transition-colors hover:bg-bg-frame"
          >
            <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Copy Agent Context</span>
          </button>
          <div className="my-1 border-t border-border-rule" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onRequestDelete(research);
            }}
            className="flex w-full items-center gap-2 rounded-[3px] px-2.5 py-1.5 text-left text-[12.5px] text-status-danger-text transition-colors hover:bg-status-danger-fill"
          >
            <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Delete research</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Desktop ledger table row */
export function ResearchLedgerRow(props: ResearchCardProps) {
  const { research } = props;
  return (
    <tr className="border-b border-border-rule transition-colors hover:bg-bg-workplane-subtle">
      <td className="py-3 pr-3 pl-4 sm:pl-6">
        <div className="flex items-start gap-2">
          {research.isPrimaryFocus && (
            <span
              aria-hidden="true"
              className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent-primary"
            />
          )}
          <div className="min-w-0">
            <Link
              href={`/research/${research.slug}`}
              className="font-medium text-text-primary transition-colors hover:text-accent-primary"
            >
              {research.title}
            </Link>
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11.5px] text-text-muted">{research.slug}</span>
              {research.keywords.slice(0, 3).map((keyword) => (
                <span
                  key={keyword}
                  className="rounded-[3px] border border-border-rule bg-bg-workplane-subtle px-1.5 py-0 text-[11px] text-text-muted"
                >
                  {keyword}
                </span>
              ))}
            </div>
          </div>
        </div>
      </td>
      <td className="px-3 py-3 whitespace-nowrap">
        <div className="flex items-center gap-1.5">
          <StatusPill variant={RESEARCH_STATUS_VARIANTS[research.status]}>
            {RESEARCH_STATUS_LABELS[research.status]}
          </StatusPill>
          {research.isPrimaryFocus && <StatusPill variant="accent">Focus</StatusPill>}
        </div>
      </td>
      <td className="px-3 py-3 tabular-nums text-text-primary">{research.paperCount}</td>
      <td className="px-3 py-3 tabular-nums text-text-primary">{research.openActionCount}</td>
      <td className="px-3 py-3 text-[12.5px] text-text-muted">
        {research.zoteroCollectionName ??
          (research.zoteroCollectionKey ? research.zoteroCollectionKey : "—")}
      </td>
      <td className="py-3 pr-4 pl-3 text-right whitespace-nowrap sm:pr-6">
        <div className="inline-flex items-center gap-1.5">
          <Link
            href={`/research/${research.slug}`}
            className="rounded px-2 py-1 text-[12.5px] font-medium text-accent-primary hover:bg-accent-wash"
          >
            Open
          </Link>
          <RowActionMenu {...props} />
        </div>
      </td>
    </tr>
  );
}

/** Mobile ledger item (<768px) */
export function ResearchCard(props: ResearchCardProps) {
  const { research } = props;
  return (
    <article className="flex flex-col gap-2.5 border-b border-border-rule bg-bg-workplane px-4 py-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill variant={RESEARCH_STATUS_VARIANTS[research.status]}>
              {RESEARCH_STATUS_LABELS[research.status]}
            </StatusPill>
            {research.isPrimaryFocus && <StatusPill variant="accent">Focus</StatusPill>}
          </div>
          <h3 className="mt-1.5 text-[14px]/[1.35] font-semibold text-text-primary">
            <Link href={`/research/${research.slug}`} className="hover:text-accent-primary">
              {research.title}
            </Link>
          </h3>
          <p className="mt-0.5 truncate font-mono text-[11.5px] text-text-muted">{research.slug}</p>
        </div>
        <RowActionMenu {...props} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-text-muted">
        <span className="tabular-nums">
          {research.paperCount} papers, {research.openActionCount} open actions
        </span>
        <Link
          href={`/research/${research.slug}`}
          className="font-medium text-accent-primary hover:underline"
        >
          Open
        </Link>
      </div>
    </article>
  );
}
