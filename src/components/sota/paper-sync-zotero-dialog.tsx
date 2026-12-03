"use client";

import { TRPCClientError } from "@trpc/client";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { extractErrorMessage, SELECT_FIELD_CLASS } from "@/components/papers/paper-constants";
import { formatTimestamp } from "@/components/sota/sota-types";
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

type SyncResult = Awaited<ReturnType<typeof api.zotero.syncCollection.mutate>>;
type CheckpointState = NonNullable<SyncResult["checkpoint"]>;
type ZoteroCollectionOption = Awaited<
  ReturnType<typeof api.zotero.listCollections.query>
>["collections"][number];

type SyncTotals = {
  added: number;
  updated: number;
  linked: number;
  skippedLocallyModified: string[];
  markedDeleted: number;
  previousSyncedAt: Date | null;
  lastSyncedAt: Date | null;
};

type SyncInterruption =
  | { kind: "rate_limited"; retryAfterSeconds: number; checkpoint: CheckpointState | null }
  | { kind: "timeout"; checkpoint: CheckpointState | null }
  | { kind: "error"; message: string; showCliFallback: boolean };

const EMPTY_TOTALS: SyncTotals = {
  added: 0,
  updated: 0,
  linked: 0,
  skippedLocallyModified: [],
  markedDeleted: 0,
  previousSyncedAt: null,
  lastSyncedAt: null,
};

function getTrpcErrorCode(error: unknown): string | null {
  if (error instanceof TRPCClientError) {
    const code = (error.data as { code?: unknown } | undefined)?.code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

function extractRetryAfterSeconds(error: unknown, fallback = 15): number {
  const message = extractErrorMessage(error, "");
  const match = /(\d+)\s*s(?:ec(?:ond)?s?)?/i.exec(message);
  if (match?.[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallback;
}

export type PaperSyncZoteroDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  paperId: string;
  defaultCollectionKey: string | null;
  defaultCollectionName: string | null;
  zoteroConnected: boolean;
  onSynced: () => Promise<void>;
};

export function PaperSyncZoteroDialog(props: PaperSyncZoteroDialogProps) {
  if (!props.open) {
    return <Dialog open={false} onOpenChange={props.onOpenChange} />;
  }
  return (
    <PaperSyncZoteroDialogBody
      key={`${props.paperId}:${props.defaultCollectionKey ?? "all"}`}
      {...props}
    />
  );
}

function PaperSyncZoteroDialogBody({
  open,
  onOpenChange,
  paperId,
  defaultCollectionKey,
  defaultCollectionName,
  zoteroConnected,
  onSynced,
}: PaperSyncZoteroDialogProps) {
  const selectId = useId();
  const [collections, setCollections] = useState<ZoteroCollectionOption[]>([]);
  const [loadingCollections, setLoadingCollections] = useState(zoteroConnected);
  const [collectionKey, setCollectionKey] = useState(defaultCollectionKey ?? "");
  const [autoLink, setAutoLink] = useState(true);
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

  const cliFallbackCommand = collectionKey
    ? `risetkit ref sync-zotero --collection ${collectionKey} --paper ${paperId} --recursive`
    : `risetkit ref sync-zotero --paper ${paperId} --recursive`;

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
    let acc = resumeFrom ? { ...totals } : { ...EMPTY_TOTALS, skippedLocallyModified: [] };

    try {
      while (!stopRequestedRef.current) {
        const result = await api.zotero.syncCollection.mutate({
          collectionKey: collectionKey || undefined,
          paperId,
          autoLink,
          includeSubcollections: collectionKey ? includeSubcollections : false,
          force: forceOverwrite,
          forceOverwrite,
          checkpoint: currentCheckpoint ?? undefined,
        });

        acc = {
          added: acc.added + result.added,
          updated: acc.updated + result.updated,
          linked: acc.linked + result.linked,
          skippedLocallyModified: Array.from(
            new Set([...acc.skippedLocallyModified, ...result.skippedLocallyModified]),
          ),
          markedDeleted: acc.markedDeleted + result.markedDeleted,
          previousSyncedAt: acc.previousSyncedAt ?? result.previousSyncedAt ?? null,
          lastSyncedAt: result.lastSyncedAt ?? acc.lastSyncedAt,
        };
        setTotals(acc);

        if (result.checkpoint) {
          currentCheckpoint = result.checkpoint;
          setCheckpoint(result.checkpoint);
          setProcessedCount(result.checkpoint.processed);
        }

        if (result.status === "completed") {
          setCompleted(true);
          setCheckpoint(null);
          toast.success(
            `Sync complete: ${acc.added} added, ${acc.updated} updated, ${acc.linked} linked.`,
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
    } catch (error) {
      const code = getTrpcErrorCode(error);
      if (code === "TOO_MANY_REQUESTS") {
        const retrySeconds = extractRetryAfterSeconds(error, 15);
        setCountdown(retrySeconds);
        setInterruption({
          kind: "rate_limited",
          retryAfterSeconds: retrySeconds,
          checkpoint: currentCheckpoint,
        });
      } else if (code === "TIMEOUT") {
        setInterruption({
          kind: "timeout",
          checkpoint: currentCheckpoint,
        });
      } else {
        const message = extractErrorMessage(error, "Zotero sync failed.");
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
            Sync Zotero items into your shared Reference Library and link collection members to this paper.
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
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor={selectId}>Collection scope</Label>
                  {totals.lastSyncedAt && (
                    <span className="font-mono text-[11px] text-text-muted">
                      Last synced: {formatTimestamp(totals.lastSyncedAt)}
                    </span>
                  )}
                </div>
                <select
                  id={selectId}
                  value={collectionKey}
                  onChange={(event) => {
                    setCollectionKey(event.target.value);
                    setCompleted(false);
                    setInterruption(null);
                    setCheckpoint(null);
                  }}
                  disabled={running || loadingCollections}
                  className={SELECT_FIELD_CLASS}
                >
                  <option value="">Entire Zotero Library</option>
                  {defaultCollectionKey &&
                    !collections.some((col) => col.key === defaultCollectionKey) && (
                      <option value={defaultCollectionKey}>
                        {defaultCollectionName ?? defaultCollectionKey}
                      </option>
                    )}
                  {collections.map((collection) => (
                    <option key={collection.key} value={collection.key}>
                      {collection.name} ({collection.numItems} items)
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5 rounded-md border border-border-hairline bg-bg-canvas p-3">
                <label className="flex items-start gap-2.5 text-[12px]">
                  <input
                    type="checkbox"
                    checked={autoLink}
                    onChange={(event) => setAutoLink(event.target.checked)}
                    disabled={running}
                    className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                  />
                  <span>
                    <span className="font-medium text-text-primary">Auto-link to this paper</span>
                    <span className="block text-text-muted">
                      Links both newly imported items and already-cached collection members even when Zotero returns no changes.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-[12px]">
                  <input
                    type="checkbox"
                    checked={includeSubcollections}
                    onChange={(event) => setIncludeSubcollections(event.target.checked)}
                    disabled={running || !collectionKey}
                    className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                  />
                  <span>
                    <span className="font-medium text-text-primary">
                      Include subcollections (web cap: 5)
                    </span>
                    <span className="block text-text-muted">
                      For deeper trees, run the local CLI:{" "}
                      <code className="font-mono text-[11px] text-text-primary">
                        {cliFallbackCommand}
                      </code>
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-[12px]">
                  <input
                    type="checkbox"
                    checked={forceOverwrite}
                    onChange={(event) => setForceOverwrite(event.target.checked)}
                    disabled={running}
                    className="mt-0.5 size-4 rounded border-border-hairline accent-accent-primary"
                  />
                  <span>
                    <span className="font-medium text-text-primary">
                      Force overwrite locally modified fields
                    </span>
                    <span className="block text-text-muted">
                      Replace unpushed local edits with Zotero values instead of skipping them.
                    </span>
                  </span>
                </label>
              </div>

              {running && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-border-hairline bg-bg-canvas px-3 py-2.5 text-[12px]">
                  <span className="inline-flex items-center gap-2 font-medium text-text-primary">
                    <RefreshCw size={13} className="animate-spin text-accent-primary" />
                    <span>Syncing collection…</span>
                  </span>
                  <span className="font-mono text-[11px] text-text-muted tabular-nums">
                    {processedCount} processed
                  </span>
                </div>
              )}

              {(completed ||
                totals.added > 0 ||
                totals.updated > 0 ||
                totals.linked > 0 ||
                totals.markedDeleted > 0 ||
                totals.skippedLocallyModified.length > 0) && (
                <div className="space-y-2 rounded-md border border-border-hairline bg-bg-canvas p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-medium text-text-primary">
                      {completed && (
                        <CheckCircle2 size={14} className="text-status-done-text" aria-hidden="true" />
                      )}
                      <span>{completed ? "Sync summary" : "Sync progress"}</span>
                    </span>
                    {totals.lastSyncedAt && (
                      <StatusPill variant="neutral">
                        Synced {formatTimestamp(totals.lastSyncedAt)}
                      </StatusPill>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-2 text-center font-mono text-[11px] tabular-nums">
                    <div className="rounded border border-border-hairline bg-bg-surface p-2">
                      <div className="text-[14px] font-semibold text-text-primary">{totals.added}</div>
                      <div className="text-text-muted">Added</div>
                    </div>
                    <div className="rounded border border-border-hairline bg-bg-surface p-2">
                      <div className="text-[14px] font-semibold text-text-primary">{totals.updated}</div>
                      <div className="text-text-muted">Updated</div>
                    </div>
                    <div className="rounded border border-border-hairline bg-bg-surface p-2">
                      <div className="text-[14px] font-semibold text-text-primary">{totals.linked}</div>
                      <div className="text-text-muted">Linked</div>
                    </div>
                    <div className="rounded border border-border-hairline bg-bg-surface p-2">
                      <div className="text-[14px] font-semibold text-text-primary">
                        {totals.skippedLocallyModified.length}
                      </div>
                      <div className="text-text-muted">Skipped</div>
                    </div>
                    <div className="rounded border border-border-hairline bg-bg-surface p-2">
                      <div className="text-[14px] font-semibold text-text-primary">
                        {totals.markedDeleted}
                      </div>
                      <div className="text-text-muted">Trashed</div>
                    </div>
                  </div>
                </div>
              )}

              {interruption?.kind === "rate_limited" && (
                <div className="space-y-2 rounded-md border border-status-pending-border bg-status-pending-fill p-3 text-[12px]">
                  <div className="flex items-center gap-1.5 font-medium text-status-pending-text">
                    <Clock size={14} aria-hidden="true" />
                    <span>Zotero rate limit reached (HTTP 429)</span>
                  </div>
                  <p className="text-text-primary">
                    {countdown > 0
                      ? `Backoff active. Retry available in ${countdown}s.`
                      : "Backoff elapsed. You can resume from the last confirmed checkpoint."}
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={running || countdown > 0}
                    onClick={() => void runSyncLoop(interruption.checkpoint)}
                  >
                    {countdown > 0 ? `Retry in ${countdown}s` : "Resume Sync"}
                  </Button>
                </div>
              )}

              {interruption?.kind === "timeout" && (
                <div className="space-y-2 rounded-md border border-status-pending-border bg-status-pending-fill p-3 text-[12px]">
                  <div className="flex items-center gap-1.5 font-medium text-status-pending-text">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>Sync request timed out</span>
                  </div>
                  <p className="text-text-primary">
                    Progress up to {interruption.checkpoint?.processed ?? processedCount} items was
                    saved cleanly.
                  </p>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={running}
                    onClick={() => void runSyncLoop(interruption.checkpoint)}
                  >
                    Resume from Last Checkpoint
                  </Button>
                </div>
              )}

              {interruption?.kind === "error" && (
                <div className="space-y-2 rounded-md border border-status-danger-border bg-status-danger-fill p-3 text-[12px]">
                  <div className="flex items-center gap-1.5 font-medium text-status-danger-text">
                    <ShieldAlert size={14} aria-hidden="true" />
                    <span>{interruption.message}</span>
                  </div>
                  {interruption.showCliFallback && (
                    <div className="flex items-center justify-between gap-2 rounded border border-border-hairline bg-bg-surface px-2.5 py-1.5">
                      <code className="truncate font-mono text-[11px] text-text-primary">
                        {cliFallbackCommand}
                      </code>
                      <CopyButton value={cliFallbackCommand} label="Copy CLI" size="sm" />
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={running}
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
          {zoteroConnected && (
            <Button
              type="button"
              variant="primary"
              disabled={running || loadingCollections || countdown > 0}
              onClick={() => void runSyncLoop(checkpoint)}
            >
              {running ? "Syncing…" : checkpoint ? "Continue Sync" : "Start Sync"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
