"use client";

import { ArrowDown, ArrowUp, Columns3, PanelRightOpen, Table2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage } from "@/components/papers/paper-constants";
import { SotaInlineCell, type CellConflict } from "@/components/sota/sota-inline-cell";
import {
  formatCitation,
  toUpdatedAtMs,
  type PaperDetail,
  type PaperRefItem,
} from "@/components/sota/sota-types";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { EmptyState } from "@/components/ui/empty-state";
import {
  DEFAULT_PROPOSED_ROW_LABEL,
  getVisibleSotaColumns,
  type ProposedRow,
  type SotaFields,
} from "@/lib/sota/columns";
import { api } from "@/trpc/client";

export type SotaTableTabProps = {
  paper: PaperDetail;
  sotaRows: PaperRefItem[];
  drawerPaperRefId: string | null;
  onOpenDrawer: (paperRefId: string) => void;
  onOpenCustomizeColumns: () => void;
  onSwitchToReferences: () => void;
  onRowSotaPatched: (paperRefId: string, sotaFields: SotaFields, updatedAt: Date) => void;
  onProposedRowPatched: (proposedRow: ProposedRow | null, updatedAt: Date) => void;
  onReordered: () => Promise<void>;
};

export function SotaTableTab({
  paper,
  sotaRows,
  drawerPaperRefId,
  onOpenDrawer,
  onOpenCustomizeColumns,
  onSwitchToReferences,
  onRowSotaPatched,
  onProposedRowPatched,
  onReordered,
}: SotaTableTabProps) {
  const [reordering, setReordering] = useState(false);
  const visibleColumns = getVisibleSotaColumns(paper.sotaColumns);
  const proposedLabel = paper.proposedRow?.label ?? DEFAULT_PROPOSED_ROW_LABEL;
  const proposedCells = paper.proposedRow?.cells ?? {};

  async function moveRow(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (reordering || targetIndex < 0 || targetIndex >= sotaRows.length) return;

    const nextIds = sotaRows.map((row) => row.id);
    const currentId = nextIds[index];
    const swapId = nextIds[targetIndex];
    if (!currentId || !swapId) return;
    nextIds[index] = swapId;
    nextIds[targetIndex] = currentId;

    setReordering(true);
    try {
      await api.reference.reorderSota.mutate({
        paperId: paper.id,
        orderedPaperRefIds: nextIds,
      });
      await onReordered();
    } catch (cause) {
      toast.error(extractErrorMessage(cause, "Could not reorder SOTA rows."));
    } finally {
      setReordering(false);
    }
  }

  function handleRowConflictReload(paperRefId: string, conflict: CellConflict) {
    if (conflict.type !== "sota_field_conflict") return;
    onRowSotaPatched(paperRefId, conflict.latestSotaFields, new Date(conflict.updatedAtMs));
  }

  function handleProposedConflictReload(conflict: CellConflict) {
    if (conflict.type !== "proposed_cell_conflict") return;
    onProposedRowPatched(conflict.latestProposedRow, new Date(conflict.updatedAtMs));
  }

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-rule px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[12.5px] font-medium text-text-primary tabular-nums">
            {sotaRows.length} {sotaRows.length === 1 ? "study" : "studies"} in SOTA
          </span>
          <span className="text-[12.5px] text-text-muted">
            Click any cell to edit inline, or open the row inspector for full-row editing.
          </span>
        </div>

        <Button variant="secondary" size="sm" onClick={onOpenCustomizeColumns}>
          <Columns3 size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Customize Columns</span>
        </Button>
      </div>

      {sotaRows.length === 0 && (
        <div className="border-b border-border-rule p-4 sm:px-6">
          <EmptyState
            icon={<Table2 size={16} strokeWidth={1.75} />}
            eyebrow="SOTA Table"
            title="No studies included in the SOTA table yet"
            description="Check In SOTA on references in the References tab to compare them side by side. You can still configure columns and draft your Proposed Research comparison row below."
            action={
              <Button variant="secondary" size="sm" onClick={onSwitchToReferences}>
                Go to References
              </Button>
            }
            className="py-5"
          />
        </div>
      )}

      <div className="overflow-x-auto border-b border-border-rule bg-bg-workplane">
        <table className="w-full min-w-[780px] border-collapse text-left">
          <thead>
            <tr className="border-b border-border-rule-strong bg-bg-frame">
              <th
                scope="col"
                className="sticky left-0 z-20 w-[260px] min-w-[240px] border-r border-border-rule-strong bg-bg-frame px-4 py-2.5 align-bottom sm:pl-6"
              >
                <span className="text-[12px] font-medium text-text-muted">Study</span>
              </th>
              {visibleColumns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className="min-w-[200px] border-r border-border-rule px-3 py-2.5 align-bottom last:border-r-0"
                >
                  <span className="text-[12px] font-medium text-text-muted">{column.label}</span>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-border-rule">
            {sotaRows.map((row, index) => {
              const isLocked = drawerPaperRefId === row.id;
              const citation = formatCitation(
                row.reference.authors,
                row.reference.year,
                row.reference.title,
              );
              const isVerified = row.verificationStatus === "verified";

              return (
                <tr
                  key={row.id}
                  data-drawer-locked={isLocked ? "true" : undefined}
                  className={cn(
                    "transition-colors duration-120",
                    isLocked ? "bg-accent-wash/70" : "hover:bg-bg-workplane-subtle/70",
                  )}
                >
                  <th
                    scope="row"
                    className={cn(
                      "sticky left-0 z-10 w-[260px] min-w-[240px] border-r border-border-rule-strong px-4 py-2.5 align-top font-normal sm:pl-6",
                      isLocked
                        ? "border-l-2 border-l-accent-primary bg-accent-wash"
                        : "bg-bg-workplane",
                    )}
                  >
                    <div className="flex items-start gap-2">
                      <div className="flex shrink-0 flex-col items-center gap-0.5 pt-0.5">
                        <span className="font-mono text-[11px]/[1.2] text-text-muted tabular-nums">
                          {index + 1}
                        </span>
                        <div className="flex flex-col">
                          <button
                            type="button"
                            aria-label={`Move ${citation} up`}
                            title="Move row up"
                            disabled={reordering || index === 0}
                            onClick={() => void moveRow(index, -1)}
                            className="grid size-5 place-items-center rounded text-text-muted transition-colors duration-150 enabled:hover:bg-accent-wash enabled:hover:text-text-primary disabled:opacity-30"
                          >
                            <ArrowUp size={12} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${citation} down`}
                            title="Move row down"
                            disabled={reordering || index === sotaRows.length - 1}
                            onClick={() => void moveRow(index, 1)}
                            className="grid size-5 place-items-center rounded text-text-muted transition-colors duration-150 enabled:hover:bg-accent-wash enabled:hover:text-text-primary disabled:opacity-30"
                          >
                            <ArrowDown size={12} strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            role="img"
                            aria-label={isVerified ? "Verified" : "Unverified"}
                            title={isVerified ? "Verified" : "Unverified"}
                            className={cn(
                              "inline-block size-2 shrink-0 rounded-full",
                              isVerified ? "bg-status-done-text" : "bg-status-neutral-text/45",
                            )}
                          />
                          <span className="truncate text-[12px]/[1.35] font-semibold text-text-primary">
                            {citation}
                          </span>
                        </div>
                        <p className="line-clamp-2 text-[11px]/[1.35] text-text-muted">
                          {row.reference.title}
                        </p>
                      </div>

                      <button
                        type="button"
                        aria-label={`Open detail drawer for ${citation}`}
                        title="Expand row in detail drawer"
                        onClick={() => onOpenDrawer(row.id)}
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded transition-colors duration-150",
                          isLocked
                            ? "bg-accent-primary text-accent-on-primary"
                            : "text-text-muted hover:bg-accent-wash hover:text-text-primary",
                        )}
                      >
                        <PanelRightOpen size={14} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </div>
                  </th>

                  {visibleColumns.map((column) => (
                    <td
                      key={column.key}
                      className="min-w-[200px] border-r border-border-hairline px-2 py-2 align-top last:border-r-0"
                    >
                      <SotaInlineCell
                        flushId={`sota:${row.id}:${column.key}`}
                        flushLabel={`${citation} · ${column.label}`}
                        value={row.sotaFields[column.key] ?? ""}
                        ariaLabel={`${citation} ${column.label}`}
                        lockedByDrawer={isLocked}
                        onCommit={async (nextValue, { force, overrideUpdatedAtMs }) => {
                          const updated = await api.reference.patchSotaField.mutate({
                            paperReferenceId: row.id,
                            key: column.key,
                            value: nextValue,
                            expectedUpdatedAt: overrideUpdatedAtMs ?? toUpdatedAtMs(row.updatedAt),
                            force,
                          });
                          onRowSotaPatched(row.id, updated.sotaFields, updated.updatedAt);
                        }}
                        onReloadFromConflict={(conflict) =>
                          handleRowConflictReload(row.id, conflict)
                        }
                      />
                    </td>
                  ))}
                </tr>
              );
            })}

            <tr className="border-t-2 border-accent-primary bg-bg-workplane-subtle">
              <th
                scope="row"
                className="sticky left-0 z-10 w-[260px] min-w-[240px] border-r border-border-rule-strong border-l-2 border-l-accent-primary bg-bg-workplane-subtle px-4 py-2.5 align-top font-normal sm:pl-6"
              >
                <SotaInlineCell
                  flushId={`proposed:${paper.id}:label`}
                  flushLabel={`${proposedLabel} · Label`}
                  value={proposedLabel}
                  placeholder={DEFAULT_PROPOSED_ROW_LABEL}
                  ariaLabel="Proposed comparison row label"
                  singleLine
                  emphasize
                  subtitle="Editable comparison row"
                  onCommit={async (nextLabel, { force, overrideUpdatedAtMs }) => {
                    const resolvedLabel =
                      nextLabel.trim().length > 0 ? nextLabel.trim() : DEFAULT_PROPOSED_ROW_LABEL;
                    const updated = await api.paper.patchProposedCell.mutate({
                      paperId: paper.id,
                      label: resolvedLabel,
                      expectedUpdatedAt: overrideUpdatedAtMs ?? toUpdatedAtMs(paper.updatedAt),
                      force,
                    });
                    onProposedRowPatched(updated.proposedRow, updated.updatedAt);
                  }}
                  onReloadFromConflict={handleProposedConflictReload}
                />
              </th>

              {visibleColumns.map((column) => (
                <td
                  key={column.key}
                  className="min-w-[200px] border-r border-border-rule bg-bg-workplane-subtle px-2 py-2 align-top last:border-r-0"
                >
                  <SotaInlineCell
                    flushId={`proposed:${paper.id}:${column.key}`}
                    flushLabel={`${proposedLabel} · ${column.label}`}
                    value={proposedCells[column.key] ?? ""}
                    placeholder={`Add ${column.label.toLowerCase()}…`}
                    ariaLabel={`${proposedLabel} ${column.label}`}
                    onCommit={async (nextValue, { force, overrideUpdatedAtMs }) => {
                      const updated = await api.paper.patchProposedCell.mutate({
                        paperId: paper.id,
                        key: column.key,
                        value: nextValue,
                        expectedUpdatedAt: overrideUpdatedAtMs ?? toUpdatedAtMs(paper.updatedAt),
                        force,
                      });
                      onProposedRowPatched(updated.proposedRow, updated.updatedAt);
                    }}
                    onReloadFromConflict={handleProposedConflictReload}
                  />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
