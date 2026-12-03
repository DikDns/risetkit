"use client";

import { AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  extractErrorMessage,
  extractRetryAfterSeconds,
  isRateLimitError,
  isTimeoutError,
  type SyncCollectionResult,
  type ZoteroCollectionSummary,
} from "@/components/library/helpers";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { StatusPill } from "@/components/ui/status-pill";
import { api } from "@/trpc/client";

type CheckpointState = NonNullable<SyncCollectionResult["checkpoint"]>;

type SyncTotals = {
  added: number;
  updated: number;
  skippedLocallyModified: string[];
  markedDeleted: number;
  lastSyncedAt: Date | null;
};

type SyncInterruption =
  | { kind: "rate_limited"; retryAfterSeconds: number; checkpoint: CheckpointState | null }
  | { kind: "timeout"; checkpoint: CheckpointState | null }
  | { kind: "error"; message: string; showCliFallback: boolean };

const EMPTY_TOTALS: SyncTotals = {
  added: 0,
  updated: 0,
  skippedLocallyModified: [],
  markedDeleted: 0,
  lastSyncedAt: null,
};

type SyncCollectionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  zoteroConnected: boolean;
  onSynced: () => void | Promise<void>;
};

export function SyncCollectionDialog(props: SyncCollectionDialogProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return <SyncCollectionDialogBody {...props} />;
}

function SyncCollectionDialogBody({
  open,
  onOpenChange,
  zoteroConnected,
  onSynced,
}: SyncCollectionDialogProps) {
  const [collections, setCollections] = useState<ZoteroCollectionSummary[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(zoteroConnected);
  const [collectionKey, setCollectionKey] = useState("");
  const [includeSubcollections, setIncludeSubcollections] = useState(false);
  const [forceOverwrite, setForceOverwrite] = useState(false);

  const [running, setRunning] = useState(false);
  const [processedCount, setProcessedCount] = useState(0);
  const [checkpoint, setCheckpoint] = useState<CheckpointState | null>(null);
  const [totals, setTotals] = useState<SyncTotals>(EMPTY_TOTALS);
  const [completed, setCompleted] = useState(false);
  const [interruption, setInterruption] = useState<SyncInterruption | null>(null);
  const [countdown, setCountdown] = useState(0);

  const stopRequestedRef = useRef(false);

  useEffect(() => {
    if (!zoteroConnected) return;
    let active = true;
    void api.zotero.listCollections
      .query()
      .then((res) => {
        if (active) setCollections(res.collections);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingCollections(false);
      });
    return () => {
      active = false;
      stopRequestedRef.current = true;
    };
  }, [zoteroConnected]);

  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  async function runSyncLoop(resumeFrom: CheckpointState | null) {
    stopRequestedRef.current = false;
    setRunning(true);
    setCompleted(false);
    setInterruption(null);
    if (!resumeFrom) {
      setTotals(EMPTY_TOTALS);
      setProcessedCount(0);
      setCheckpoint(null);
    }

    let currentCheckpoint = resumeFrom;
    let accTotals = resumeFrom ? { ...totals } : { ...EMPTY_TOTALS, skippedLocallyModified: [] };

    try {
      while (!stopRequestedRef.current) {
        const result = await api.zotero.syncCollection.mutate({
          collectionKey: collectionKey || undefined,
          autoLink: false,
          includeSubcollections: collectionKey ? includeSubcollections : false,
          force: forceOverwrite,
          forceOverwrite,
          checkpoint: currentCheckpoint ?? undefined,
        });

        const mergedSkipped = Array.from(
          new Set([...accTotals.skippedLocallyModified, ...result.skippedLocallyModified]),
        );
        accTotals = {
          added: accTotals.added + result.added,
          updated: accTotals.updated + result.updated,
          skippedLocallyModified: mergedSkipped,
          markedDeleted: accTotals.markedDeleted + result.markedDeleted,
          lastSyncedAt: result.lastSyncedAt ?? accTotals.lastSyncedAt,
        };
        setTotals(accTotals);

        if (result.checkpoint) {
          currentCheckpoint = result.checkpoint;
          setCheckpoint(result.checkpoint);
          setProcessedCount(result.checkpoint.processed);
        }

        if (result.status === "completed") {
          setCompleted(true);
          setCheckpoint(null);
          toast.success(
            `Zotero sync complete: ${accTotals.added} added, ${accTotals.updated} updated.`,
          );
          await onSynced();
          break;
        }

        if (result.status === "rate_limited") {
          const retrySeconds = result.retryAfterSeconds ?? 15;
          setCountdown(retrySeconds);
          setInterruption({
            kind: "rate_limited",
            retryAfterSeconds: retrySeconds,
            checkpoint: result.checkpoint,
          });
          await onSynced();
          break;
        }

        if (result.status === "timeout") {
          setInterruption({
            kind: "timeout",
            checkpoint: result.checkpoint,
          });
          await onSynced();
          break;
        }

        if (result.status !== "partial" || !result.checkpoint) {
          setCompleted(true);
          await onSynced();
          break;
        }
      }
    } catch (err) {
      if (isRateLimitError(err)) {
        const retrySeconds = extractRetryAfterSeconds(err, 15);
        setCountdown(retrySeconds);
        setInterruption({
          kind: "rate_limited",
          retryAfterSeconds: retrySeconds,
          checkpoint: currentCheckpoint,
        });
      } else if (isTimeoutError(err)) {
        setInterruption({
          kind: "timeout",
          checkpoint: currentCheckpoint,
        });
      } else {
        const message = extractErrorMessage(err, "Zotero sync failed.");
        setInterruption({
          kind: "error",
          message,
          showCliFallback: message.includes("--recursive") || message.includes("subcollections"),
        });
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (running && !nextOpen) return;
        onOpenChange(nextOpen);
      }}
    >
      <DialogContent size="md" showCloseButton={!running}>
        <DialogHeader>
          <DialogTitle>Sync Zotero Collection</DialogTitle>
          <DialogDescription>
            Pull bibliographic updates from Zotero into your shared library. Locally modified items are protected unless force overwrite is enabled.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {!zoteroConnected ? (
            <div className="rounded-md border border-border-hairline bg-bg-canvas p-4 text-[12px]">
              <p className="font-medium text-text-primary">Zotero is not connected.</p>
              <p className="mt-1 text-text-muted">
                Connect your Zotero API key in Settings before syncing collections.
              </p>
              <Button asChild variant="primary" size="sm" className="mt-3">
                <Link href="/settings#zotero" onClick={() => onOpenChange(false)}>
                  Open Zotero Settings
                </Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="sync-collection-select">Collection scope</Label>
                <select
                  id="sync-collection-select"
                  value={collectionKey}
                  onChange={(event) => {
                    setCollectionKey(event.target.value);
                    setCompleted(false);
                    setInterruption(null);
                    setCheckpoint(null);
                  }}
                  disabled={running || loadingCollections}
                  className="h-9 w-full rounded-md border border-border-hairline bg-bg-canvas px-2.5 text-[13px] text-text-primary focus-visible:border-accent-primary disabled:opacity-50"
                >
                  <option value="">Entire Zotero Library</option>
                  {collections.map((collection) => (
                    <option key={collection.key} value={collection.key}>
                      {collection.name} ({collection.numItems} items)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5 rounded-md border border-border-hairline bg-bg-canvas p-3 text-[12px]">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={includeSubcollections}
                    onChange={(event) => setIncludeSubcollections(event.target.checked)}
                    disabled={running || !collectionKey}
                    className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                  />
                  <div>
                    <span className="font-medium text-text-primary">Include subcollections</span>
                    <p className="text-[11px] text-text-muted">
                      Web sync supports up to 5 subcollections. For deeper trees, run{" "}
                      <code className="font-mono text-text-primary">
                        risetkit ref sync-zotero --recursive
                      </code>
                      .
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={forceOverwrite}
                    onChange={(event) => setForceOverwrite(event.target.checked)}
                    disabled={running}
                    className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                  />
                  <div>
                    <span className="font-medium text-text-primary">
                      Force overwrite locally modified items
                    </span>
                    <p className="text-[11px] text-text-muted">
                      Off by default so unpushed local edits are skipped rather than overwritten.
                    </p>
                  </div>
                </label>
              </div>

              {running && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-3 rounded-md border border-accent-primary/40 bg-accent-wash px-3.5 py-2.5 text-[12px]"
                >
                  <div className="flex items-center gap-2 text-text-primary">
                    <RefreshCw
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="animate-spin text-accent-primary"
                    />
                    <span>
                      Syncing Zotero items…{" "}
                      {processedCount > 0 && (
                        <span className="font-mono text-[11px] text-text-muted">
                          ({processedCount} processed)
                        </span>
                      )}
                    </span>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      stopRequestedRef.current = true;
                    }}
                  >
                    Pause
                  </Button>
                </div>
              )}

              {interruption?.kind === "rate_limited" && (
                <div
                  role="alert"
                  data-sync-rate-limit
                  className="space-y-2.5 rounded-md border border-status-pending-text/40 bg-status-pending-fill p-3.5 text-[12px]"
                >
                  <div className="flex items-start gap-2">
                    <ShieldAlert
                      size={15}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-status-pending-text"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold text-status-pending-text">
                        Zotero Rate Limit (HTTP 429)
                      </p>
                      <p className="text-text-muted">
                        {countdown > 0
                          ? `Zotero asked us to slow down. Wait ${countdown}s before resuming from your last checkpoint.`
                          : "Backoff window elapsed. You can resume syncing from your last checkpoint."}
                      </p>
                      {interruption.checkpoint && (
                        <p className="font-mono text-[11px] text-text-muted">
                          Checkpoint: {interruption.checkpoint.processed} items processed (scope #
                          {interruption.checkpoint.nextScopeIndex + 1}, offset{" "}
                          {interruption.checkpoint.nextStart})
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={running || countdown > 0}
                    onClick={() => void runSyncLoop(interruption.checkpoint)}
                  >
                    {countdown > 0 ? `Wait ${countdown}s…` : "Resume Sync"}
                  </Button>
                </div>
              )}

              {interruption?.kind === "timeout" && (
                <div
                  role="alert"
                  data-sync-timeout
                  className="space-y-2.5 rounded-md border border-status-danger-border bg-status-danger-fill p-3.5 text-[12px]"
                >
                  <div className="flex items-start gap-2">
                    <Clock
                      size={15}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-status-danger-text"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold text-status-danger-text">
                        Sync Timeout — Progress Saved at Checkpoint
                      </p>
                      <p className="text-text-muted">
                        The sync request timed out before finishing. Resume from the last confirmed checkpoint without creating duplicates.
                      </p>
                      {interruption.checkpoint && (
                        <p className="font-mono text-[11px] text-text-muted">
                          Last confirmed checkpoint: {interruption.checkpoint.processed} items (scope #
                          {interruption.checkpoint.nextScopeIndex + 1}, offset{" "}
                          {interruption.checkpoint.nextStart})
                        </p>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={running}
                    onClick={() => void runSyncLoop(interruption.checkpoint)}
                  >
                    <RefreshCw size={13} strokeWidth={1.75} aria-hidden="true" />
                    Resume from Last Checkpoint
                  </Button>
                </div>
              )}

              {interruption?.kind === "error" && (
                <div
                  role="alert"
                  className="space-y-2 rounded-md border border-status-danger-border bg-status-danger-fill p-3.5 text-[12px] text-status-danger-text"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={15} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
                    <p>{interruption.message}</p>
                  </div>
                  {interruption.showCliFallback && (
                    <div className="flex items-center justify-between gap-2 rounded border border-border-hairline bg-bg-canvas px-2.5 py-1.5 text-text-primary">
                      <code className="truncate font-mono text-[11px]">
                        risetkit ref sync-zotero --recursive
                      </code>
                      <CopyButton
                        value="risetkit ref sync-zotero --recursive"
                        label="Copy"
                        toastMessage="CLI command copied."
                      />
                    </div>
                  )}
                </div>
              )}

              {(completed ||
                totals.added > 0 ||
                totals.updated > 0 ||
                totals.skippedLocallyModified.length > 0 ||
                totals.markedDeleted > 0) && (
                <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="eyebrow text-text-muted">Sync summary</span>
                    {completed && (
                      <StatusPill variant="done">
                        <CheckCircle2 size={11} strokeWidth={1.75} aria-hidden="true" />
                        Complete
                      </StatusPill>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div>
                      <p className="text-[11px] text-text-muted">Added</p>
                      <p className="font-mono text-[13px] font-medium text-text-primary">
                        {totals.added}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-text-muted">Updated</p>
                      <p className="font-mono text-[13px] font-medium text-text-primary">
                        {totals.updated}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-text-muted">Skipped local</p>
                      <p className="font-mono text-[13px] font-medium text-text-primary">
                        {totals.skippedLocallyModified.length}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-text-muted">Trashed</p>
                      <p className="font-mono text-[13px] font-medium text-text-primary">
                        {totals.markedDeleted}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          <Button
            variant="secondary"
            size="sm"
            disabled={running}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          {zoteroConnected && (
            <Button
              variant="primary"
              size="sm"
              disabled={running || (interruption?.kind === "rate_limited" && countdown > 0)}
              onClick={() => void runSyncLoop(checkpoint)}
            >
              <RefreshCw
                size={13}
                strokeWidth={1.75}
                aria-hidden="true"
                className={running ? "animate-spin" : undefined}
              />
              {running ? "Syncing…" : checkpoint ? "Resume Sync" : "Start Sync"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
