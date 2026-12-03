"use client";

import { AlertTriangle, Check, Loader2, Lock } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { extractErrorMessage } from "@/components/papers/paper-constants";
import { useRegisterSotaFlush } from "@/components/session/sota-flush-registry";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import {
  parseConflictPayload,
  type ProposedCellConflict,
  type SotaFieldConflict,
} from "@/lib/sota/conflict";

export type CellConflict = SotaFieldConflict | ProposedCellConflict;

export type SotaInlineCellProps = {
  flushId: string;
  /** Human-readable cell label for lock flush dialog (e.g. `"Smith (2024) · Method"`). */
  flushLabel: string;
  value: string;
  placeholder?: string;
  ariaLabel: string;
  lockedByDrawer?: boolean;
  singleLine?: boolean;
  emphasize?: boolean;
  subtitle?: string;
  onCommit: (
    nextValue: string,
    options: { force: boolean; overrideUpdatedAtMs?: number },
  ) => Promise<void>;
  onReloadFromConflict: (conflict: CellConflict) => void;
};

export function SotaInlineCell({
  flushId,
  flushLabel,
  value,
  placeholder = "Click to add…",
  ariaLabel,
  lockedByDrawer = false,
  singleLine = false,
  emphasize = false,
  subtitle,
  onCommit,
  onReloadFromConflict,
}: SotaInlineCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const [savedBriefly, setSavedBriefly] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [conflict, setConflict] = useState<CellConflict | null>(null);

  const draftRef = useRef(draft);
  const valueRef = useRef(value);
  const savingRef = useRef(false);
  const inFlightSaveRef = useRef<Promise<void> | null>(null);
  const skipBlurRef = useRef(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [prevValue, setPrevValue] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (!editing && !conflict && !saving) {
      setDraft(value);
    }
  }

  const [prevLocked, setPrevLocked] = useState(lockedByDrawer);
  if (prevLocked !== lockedByDrawer) {
    setPrevLocked(lockedByDrawer);
    if (lockedByDrawer && editing) {
      setEditing(false);
      setDraft(value);
      setConflict(null);
      setErrorMessage("");
    }
  }

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    if (!editing) return;
    if (singleLine) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else {
      textareaRef.current?.focus();
      const length = textareaRef.current?.value.length ?? 0;
      textareaRef.current?.setSelectionRange(length, length);
    }
  }, [editing, singleLine]);

  useEffect(() => {
    if (!savedBriefly) return;
    const timer = setTimeout(() => setSavedBriefly(false), 1_400);
    return () => clearTimeout(timer);
  }, [savedBriefly]);

  const commitDraft = useCallback(
    async (
      nextValue: string,
      options: { force: boolean; overrideUpdatedAtMs?: number; closeAfter: boolean },
    ) => {
      if (inFlightSaveRef.current) return inFlightSaveRef.current;
      if (!options.force && nextValue === valueRef.current) {
        if (options.closeAfter) {
          setEditing(false);
        }
        setConflict(null);
        setErrorMessage("");
        return;
      }

      const promise = (async () => {
        savingRef.current = true;
        setSaving(true);
        setErrorMessage("");

        try {
          await onCommit(nextValue, {
            force: options.force,
            overrideUpdatedAtMs: options.overrideUpdatedAtMs,
          });
          setConflict(null);
          if (options.closeAfter) {
            setEditing(false);
          }
          setSavedBriefly(true);
        } catch (cause) {
          const parsed = parseConflictPayload(cause);
          if (
            parsed &&
            (parsed.type === "sota_field_conflict" || parsed.type === "proposed_cell_conflict")
          ) {
            setConflict(parsed);
            setEditing(true);
            throw cause;
          }
          setErrorMessage(extractErrorMessage(cause, "Could not save cell."));
          throw cause;
        } finally {
          savingRef.current = false;
          inFlightSaveRef.current = null;
          setSaving(false);
        }
      })();

      inFlightSaveRef.current = promise;
      return promise;
    },
    [onCommit],
  );

  const isDirty = (editing || conflict !== null) && draft !== value;

  const flushHandler = useMemo(() => {
    if (!isDirty || lockedByDrawer) return null;
    return {
      id: flushId,
      label: flushLabel,
      flush: async () => {
        await commitDraft(draftRef.current, { force: false, closeAfter: false });
      },
    };
  }, [commitDraft, flushId, flushLabel, isDirty, lockedByDrawer]);

  useRegisterSotaFlush(flushHandler);

  function startEditing() {
    if (lockedByDrawer) return;
    setDraft(value);
    setErrorMessage("");
    setEditing(true);
  }

  function cancelEditing() {
    skipBlurRef.current = true;
    setDraft(value);
    setConflict(null);
    setErrorMessage("");
    setEditing(false);
    queueMicrotask(() => {
      skipBlurRef.current = false;
    });
  }

  function handleBlur() {
    if (skipBlurRef.current || conflict !== null) return;
    void commitDraft(draftRef.current, { force: false, closeAfter: true }).catch(() => {
      // Inline conflict or error state is displayed inside the cell.
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      cancelEditing();
      return;
    }
    if (
      (singleLine && event.key === "Enter") ||
      (!singleLine && event.key === "Enter" && (event.metaKey || event.ctrlKey))
    ) {
      event.preventDefault();
      skipBlurRef.current = true;
      void commitDraft(draftRef.current, { force: false, closeAfter: true })
        .catch(() => {
          // Conflict or error stays visible for explicit resolution.
        })
        .finally(() => {
          skipBlurRef.current = false;
        });
    }
  }

  function handleReloadLatest() {
    if (!conflict) return;
    const latest = conflict.latestValue;
    onReloadFromConflict(conflict);
    setDraft(latest);
    setConflict(null);
    setErrorMessage("");
    setEditing(false);
  }

  function handleOverwrite() {
    if (!conflict) return;
    const expectedMs = conflict.updatedAtMs;
    void commitDraft(draftRef.current, {
      force: true,
      overrideUpdatedAtMs: expectedMs,
      closeAfter: true,
    }).catch(() => {
      // Error displayed inline.
    });
  }

  if (editing && !lockedByDrawer) {
    return (
      <div className="space-y-2">
        {singleLine ? (
          <input
            ref={inputRef}
            type="text"
            aria-label={ariaLabel}
            value={draft}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            className="h-7 w-full rounded border border-accent-primary bg-bg-canvas px-2 text-[12px]/[1.35] font-semibold text-text-primary focus-visible:outline-none"
          />
        ) : (
          <textarea
            ref={textareaRef}
            aria-label={ariaLabel}
            value={draft}
            rows={3}
            disabled={saving}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="min-h-[68px] w-full resize-y rounded border border-accent-primary bg-bg-canvas px-2 py-1.5 text-[12px]/[1.4] text-text-primary placeholder:text-text-muted focus-visible:outline-none"
          />
        )}

        <div className="flex items-center justify-between gap-2 text-[10px] text-text-muted">
          <span className="font-mono">
            {singleLine ? "Enter saves · Esc cancels" : "Cmd/Ctrl+Enter saves · Esc cancels"}
          </span>
          {saving && (
            <span className="inline-flex items-center gap-1 text-accent-primary">
              <Loader2 size={11} className="animate-spin" aria-hidden="true" />
              Saving…
            </span>
          )}
        </div>

        {errorMessage && !conflict && (
          <p
            role="alert"
            className="rounded border border-status-danger-border bg-status-danger-fill px-2 py-1 text-[11px]/[1.35] text-status-danger-text"
          >
            {errorMessage}
          </p>
        )}

        {conflict && (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-status-pending-text/30 bg-status-pending-fill p-2.5 text-[11px]/[1.4] text-status-pending-text"
          >
            <div className="flex items-start gap-1.5 font-medium">
              <AlertTriangle size={13} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>Updated elsewhere. Your local draft is preserved.</span>
            </div>
            <div className="rounded border border-border-hairline bg-bg-canvas px-2 py-1.5 text-text-primary">
              <p className="eyebrow text-[9px] text-text-muted">Newer saved value</p>
              <p className="mt-0.5 whitespace-pre-wrap text-[11px]/[1.35]">
                {conflict.latestValue.trim().length > 0 ? conflict.latestValue : "(empty)"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleReloadLatest}
              >
                Reload latest
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={saving}
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleOverwrite}
              >
                Overwrite
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={lockedByDrawer}
      aria-label={ariaLabel}
      title={lockedByDrawer ? "Editing in detail drawer" : "Click to edit"}
      onClick={startEditing}
      className={cn(
        "group relative block w-full rounded px-1.5 py-1 text-left transition-colors duration-150",
        lockedByDrawer
          ? "cursor-not-allowed opacity-75"
          : "hover:bg-bg-canvas/70 focus-visible:bg-bg-canvas/70",
      )}
    >
      {value.trim().length > 0 ? (
        <span
          className={cn(
            "block whitespace-pre-wrap break-words text-[12px]/[1.4]",
            !singleLine && "line-clamp-3",
            emphasize ? "font-semibold text-text-primary" : "text-text-primary",
          )}
        >
          {value}
        </span>
      ) : (
        <span className="block text-[12px]/[1.4] text-text-muted/70">{placeholder}</span>
      )}

      {subtitle && (
        <span className="mt-0.5 block text-[11px]/[1.3] text-text-muted">{subtitle}</span>
      )}

      {lockedByDrawer && (
        <span className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-accent-primary">
          <Lock size={10} strokeWidth={1.75} aria-hidden="true" />
          Drawer open
        </span>
      )}

      {!lockedByDrawer && savedBriefly && (
        <span className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-status-done-text">
          <Check size={10} strokeWidth={2} aria-hidden="true" />
          Saved
        </span>
      )}
    </button>
  );
}
