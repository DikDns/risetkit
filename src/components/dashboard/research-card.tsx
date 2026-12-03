"use client";

import { Copy, FolderOpen, MoreHorizontal, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { DashboardResearchItem } from "@/components/dashboard/primary-focus-card";
import {
  formatCountLabel,
  RESEARCH_STATUS_LABELS,
  RESEARCH_STATUS_VARIANTS,
} from "@/components/research/format-helpers";
import { CopyButton } from "@/components/ui/copy-button";
import { StatusPill } from "@/components/ui/status-pill";

export type ResearchCardProps = {
  research: DashboardResearchItem;
  onTogglePrimaryFocus: (research: DashboardResearchItem) => void | Promise<void>;
  onCopyAgentContext: (researchId: string) => void | Promise<void>;
  onRequestDelete: (research: DashboardResearchItem) => void;
  busy?: boolean;
};

export function ResearchCard({
  research,
  onTogglePrimaryFocus,
  onCopyAgentContext,
  onRequestDelete,
  busy = false,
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
    <article className="flex flex-col justify-between rounded-md border border-border-hairline bg-bg-surface p-4 transition-colors duration-150 hover:border-accent-primary/40">
      <div>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill variant={RESEARCH_STATUS_VARIANTS[research.status]}>
                {RESEARCH_STATUS_LABELS[research.status]}
              </StatusPill>
              {research.isPrimaryFocus && <StatusPill variant="accent">Focus</StatusPill>}
            </div>
            <h3 className="mt-2 text-[14px]/[1.3] font-semibold tracking-[-0.015em] text-text-primary">
              <Link
                href={`/research/${research.slug}`}
                className="line-clamp-2 transition-colors duration-150 hover:text-accent-primary"
              >
                {research.title}
              </Link>
            </h3>
            <p className="mt-0.5 truncate font-mono text-[11px] text-text-muted">{research.slug}</p>
          </div>

          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              aria-label={`Actions for ${research.title}`}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              disabled={busy}
              onClick={() => setMenuOpen((prev) => !prev)}
              className="grid size-7 place-items-center rounded text-text-muted transition-colors duration-150 hover:bg-accent-wash hover:text-text-primary disabled:opacity-50"
            >
              <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute top-8 right-0 z-20 w-48 rounded-md border border-border-hairline bg-bg-surface p-1 shadow-sm"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    void onTogglePrimaryFocus(research);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-text-primary transition-colors hover:bg-accent-wash"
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
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-text-primary transition-colors hover:bg-accent-wash"
                >
                  <Copy size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copy Agent Context</span>
                </button>
                <div className="my-1 border-t border-border-hairline" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onRequestDelete(research);
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-status-danger-text transition-colors hover:bg-status-danger-fill"
                >
                  <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Delete research</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {research.keywords.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {research.keywords.slice(0, 4).map((keyword) => (
              <span
                key={keyword}
                className="rounded border border-border-hairline bg-bg-canvas px-1.5 py-0.5 text-[11px] text-text-muted"
              >
                {keyword}
              </span>
            ))}
            {research.keywords.length > 4 && (
              <span className="rounded border border-border-hairline bg-bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-text-muted">
                +{research.keywords.length - 4}
              </span>
            )}
          </div>
        )}

        {research.workspacePath && (
          <div className="mt-3 flex items-center justify-between gap-1.5 rounded border border-border-hairline bg-bg-canvas py-1 pr-1 pl-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <FolderOpen size={12} strokeWidth={1.75} className="shrink-0 text-text-muted" aria-hidden="true" />
              <span className="truncate font-mono text-[11px] text-text-muted">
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
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border-hairline pt-2.5">
        <span className="font-mono text-[11px] text-text-muted">
          {formatCountLabel(research.artifactCount, "file")} ·{" "}
          {formatCountLabel(research.paperCount, "paper")} ·{" "}
          {formatCountLabel(research.openActionCount, "open action")}
        </span>
        <Link
          href={`/research/${research.slug}`}
          className="text-[12px] font-medium text-accent-primary transition-opacity duration-150 hover:opacity-80"
        >
          Open
        </Link>
      </div>
    </article>
  );
}
