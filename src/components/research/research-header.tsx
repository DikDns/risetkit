"use client";

import { ArrowUpRight, MoreHorizontal, Star, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  RESEARCH_STATUS_LABELS,
  type ResearchStatus,
} from "@/components/research/format-helpers";
import type { ResearchDetail } from "@/components/research/types";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "@/components/ui/confirm-modal";
import { formatOpenProviderLabel, toSafeExternalUrl } from "@/lib/provider-label";
import { api } from "@/trpc/client";

const RESEARCH_STATUSES: readonly ResearchStatus[] = ["active", "deferred", "completed", "archived"];

export type ResearchHeaderProps = {
  research: ResearchDetail;
  onUpdated: (updated: ResearchDetail) => void;
  onRefreshSidebar: () => Promise<void>;
};

export function ResearchHeader({
  research,
  onUpdated,
  onRefreshSidebar,
}: ResearchHeaderProps) {
  const router = useRouter();
  const [statusBusy, setStatusBusy] = useState(false);
  const [focusBusy, setFocusBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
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

  async function handleStatusChange(nextStatus: ResearchStatus) {
    if (statusBusy || nextStatus === research.status) return;
    setStatusBusy(true);
    try {
      const hadFocus = research.isPrimaryFocus;
      const updated = await api.research.update.mutate({
        id: research.id,
        status: nextStatus,
      });
      onUpdated(updated);
      await onRefreshSidebar();
      if (hadFocus && nextStatus !== "active") {
        toast.success(`Status set to ${RESEARCH_STATUS_LABELS[nextStatus]} (Primary Focus cleared)`);
      } else {
        toast.success(`Status set to ${RESEARCH_STATUS_LABELS[nextStatus]}`);
      }
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update status."));
    } finally {
      setStatusBusy(false);
    }
  }

  async function handleTogglePrimaryFocus() {
    if (focusBusy) return;
    setFocusBusy(true);
    try {
      const nextFocus = !research.isPrimaryFocus;
      const wasNonActive = research.status !== "active";
      const updated = await api.research.setPrimaryFocus.mutate({
        id: research.id,
        isPrimaryFocus: nextFocus,
      });
      onUpdated(updated);
      await onRefreshSidebar();
      if (nextFocus && wasNonActive) {
        toast.success("Set as Primary Focus (status changed to Active)");
      } else if (nextFocus) {
        toast.success("Set as Primary Focus");
      } else {
        toast.success("Removed Primary Focus");
      }
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not update Primary Focus."));
    } finally {
      setFocusBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      await api.research.delete.mutate({
        id: research.id,
        confirmSlug: research.slug,
      });
      toast.success(`Deleted "${research.title}"`);
      setDeleteOpen(false);
      await onRefreshSidebar();
      router.replace("/dashboard");
    } catch (error) {
      toast.error(extractErrorMessage(error, "Could not delete research project."));
    } finally {
      setDeleting(false);
    }
  }

  const safeDocUrl = toSafeExternalUrl(research.sourceDocUrl);
  const openProviderLabel = formatOpenProviderLabel(research.sourceDocUrl);

  return (
    <header className="flex flex-col gap-3 border-b border-border-rule bg-bg-workplane px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-6">
      <div className="min-w-0 space-y-1">
        <h1 className="text-[22px]/[1.25] font-semibold tracking-[-0.02em] text-text-primary">
          {research.title}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[12px] text-text-muted">{research.slug}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="research-status-select">
          Research status
        </label>
        <select
          id="research-status-select"
          aria-label="Research status"
          value={research.status}
          disabled={statusBusy}
          onChange={(event) => void handleStatusChange(event.target.value as ResearchStatus)}
          className="h-[32px] rounded border border-border-rule-strong bg-bg-workplane px-2.5 text-[12.5px] font-medium text-text-primary transition-colors hover:bg-bg-workplane-subtle focus-visible:border-accent-primary disabled:opacity-50"
        >
          {RESEARCH_STATUSES.map((option) => (
            <option key={option} value={option}>
              {RESEARCH_STATUS_LABELS[option]}
            </option>
          ))}
        </select>

        <Button
          variant={research.isPrimaryFocus ? "primary" : "secondary"}
          size="md"
          disabled={focusBusy}
          aria-pressed={research.isPrimaryFocus}
          onClick={() => void handleTogglePrimaryFocus()}
        >
          <Star
            size={13}
            strokeWidth={1.75}
            aria-hidden="true"
            className={research.isPrimaryFocus ? "fill-current" : undefined}
          />
          <span>
            {focusBusy
              ? "Updating…"
              : research.isPrimaryFocus
                ? "Primary Focus"
                : "Set Primary Focus"}
          </span>
        </Button>

        {safeDocUrl && (
          <Button variant="secondary" size="md" asChild>
            <a href={safeDocUrl} target="_blank" rel="noopener noreferrer">
              <span>{openProviderLabel}</span>
              <ArrowUpRight size={13} strokeWidth={1.75} aria-hidden="true" />
            </a>
          </Button>
        )}

        <div ref={menuRef} className="relative">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Research options"
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <MoreHorizontal size={15} strokeWidth={1.75} aria-hidden="true" />
          </Button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute top-9 right-0 z-20 w-44 rounded-md border border-border-hairline bg-bg-surface p-1 shadow-sm"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  setDeleteOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-[12px] text-status-danger-text transition-colors hover:bg-status-danger-fill"
              >
                <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Delete Research</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete research project"
        description="This permanently deletes this research project along with its papers, advising notes, and action items. Shared references in your Reference Library (/library) will remain intact."
        confirmLabel="Delete Research"
        variant="danger"
        loading={deleting}
        confirmationValue={research.slug}
        onConfirm={handleConfirmDelete}
      />
    </header>
  );
}
