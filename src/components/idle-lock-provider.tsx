"use client";

import { LockKeyhole } from "lucide-react";
import { Dialog } from "radix-ui";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/trpc/client";
import { FLUSH_TIMEOUT, FLUSH_WARNING_KEY, flushPendingEdits, safeNextPath, type PendingEdit } from "./session/lock";

const ACTIVITY_KEY = "risetkit_activity";
const PING_INTERVAL = 61_000;
const WARNING_TIME = 60_000;
const ACTIVITY_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel"] as const;

type IdleLock = {
  lock: () => void;
  busy: boolean;
  register: (edit: PendingEdit) => () => void;
};
const IdleLockContext = createContext<IdleLock | null>(null);

export function useIdleLock() {
  const context = useContext(IdleLockContext);
  if (!context) throw new Error("IdleLockProvider is required");
  return context;
}

export function useLockFlush(edit: PendingEdit | null) {
  const { register } = useIdleLock();
  useEffect(() => {
    if (edit) return register(edit);
  }, [register, edit]);
}

type Props = {
  children: ReactNode;
  lastActivity: number;
  idleTimeoutMinutes: number;
};

export function IdleLockProvider({ children, lastActivity, idleTimeoutMinutes }: Props) {
  const [warning, setWarning] = useState(false);
  const [saveWarning, setSaveWarning] = useState(false);
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [lockError, setLockError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const handlers = useRef(new Set<PendingEdit>());
  const flushInProgress = useRef<ReturnType<typeof flushPendingEdits> | null>(null);
  const manualLockInProgress = useRef(false);
  const logoutInProgress = useRef<ReturnType<typeof api.auth.logout.mutate> | null>(null);
  const isLeaving = useRef(false);
  const staySignedIn = useRef<(() => void) | null>(null);
  const latestActivity = useRef(lastActivity);

  const register = useCallback((edit: PendingEdit) => {
    handlers.current.add(edit);
    return () => { handlers.current.delete(edit); };
  }, []);

  const flush = useCallback(() => {
    if (flushInProgress.current) return flushInProgress.current;
    const pending = flushPendingEdits(Array.from(handlers.current));
    flushInProgress.current = pending;
    void pending.result.then(() => {
      if (flushInProgress.current === pending) flushInProgress.current = null;
    });
    return pending;
  }, []);

  const finishLock = useCallback(async (force: boolean, hasUnsavedEdits: boolean) => {
    if (isLeaving.current || (!force && logoutInProgress.current)) return;
    const logout = logoutInProgress.current ?? api.auth.logout.mutate(undefined, {
      signal: force ? undefined : AbortSignal.timeout(FLUSH_TIMEOUT),
    });
    logoutInProgress.current = logout;

    if (force) {
      void logout.catch(() => {});
    } else {
      try {
        await logout;
      } catch {
        if (!isLeaving.current) setLockError(true);
        logoutInProgress.current = null;
        return;
      }
    }
    if (isLeaving.current) return;
    isLeaving.current = true;
    setLeaving(true);

    if (hasUnsavedEdits) {
      try {
        sessionStorage.setItem(FLUSH_WARNING_KEY, "true");
      } catch {
        // Storage may be blocked by browser settings.
      }
    }
    const next = safeNextPath(location.pathname + location.search + location.hash);
    location.replace(`/login?${new URLSearchParams({ locked: "1", next })}`);
  }, []);

  async function lockManually(skipSave = false) {
    if (manualLockInProgress.current || isLeaving.current) return;
    manualLockInProgress.current = true;
    setBusy(true);
    setLockError(false);
    try {
      if (skipSave) {
        await finishLock(false, true);
      } else {
        const problems = await flush().result;
        setUnsaved(problems);
        if (problems.length === 0) await finishLock(false, false);
      }
    } finally {
      manualLockInProgress.current = false;
      if (!isLeaving.current) setBusy(false);
    }
  }

  useEffect(() => {
    try {
      if (sessionStorage.getItem(FLUSH_WARNING_KEY) === "true") {
        sessionStorage.removeItem(FLUSH_WARNING_KEY);
        queueMicrotask(() => setSaveWarning(true));
      }
    } catch {
      // Storage may be blocked by browser settings.
    }
  }, []);

  useEffect(() => {
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel(ACTIVITY_KEY);
    } catch {
      // Use storage events when BroadcastChannel is unavailable.
    }

    const timeout = idleTimeoutMinutes * 60_000;
    latestActivity.current = Math.max(latestActivity.current, lastActivity);
    let lastPing = lastActivity;
    let lastEvent = 0;
    let idleTimer: ReturnType<typeof setTimeout>;
    let idleFlush: ReturnType<typeof flush> | undefined;

    function scheduleIdle() {
      clearTimeout(idleTimer);
      if (!timeout || isLeaving.current) return;
      const remaining = latestActivity.current + timeout - Date.now();
      if (remaining <= 0) {
        const pending = idleFlush ?? flush();
        void finishLock(true, pending.descriptions().length > 0);
        return;
      }

      setWarning(remaining <= WARNING_TIME);
      if (remaining <= FLUSH_TIMEOUT) idleFlush ??= flush();
      const nextCheck = remaining > WARNING_TIME ? WARNING_TIME : remaining > FLUSH_TIMEOUT ? FLUSH_TIMEOUT : 0;
      idleTimer = setTimeout(scheduleIdle, remaining - nextCheck);
    }

    function receiveActivity(at: unknown) {
      if (typeof at !== "number" || !Number.isFinite(at) || at > Date.now() || at <= latestActivity.current) return;
      latestActivity.current = at;
      idleFlush = undefined;
      scheduleIdle();
    }

    function recordActivity() {
      if (isLeaving.current) return;
      if (timeout && Date.now() >= latestActivity.current + timeout) {
        scheduleIdle();
        return;
      }
      const at = Date.now();
      receiveActivity(at);
      if (at - lastPing >= PING_INTERVAL && !logoutInProgress.current) {
        lastPing = at;
        void api.auth.ping.mutate().catch(() => {});
      }

      if (channel) {
        channel.postMessage(at);
      } else {
        try {
          localStorage.setItem(ACTIVITY_KEY, String(at));
        } catch {
          // This tab can still track its own activity.
        }
      }
    }

    function onActivity(event: Event) {
      if (!event.isTrusted || (event.target instanceof Element && event.target.closest("[data-idle-warning]"))) return;
      const now = Date.now();
      if (event.type === "pointermove" && now - lastEvent < 1_000) return;
      lastEvent = now;
      recordActivity();
    }

    function onStorage(event: StorageEvent) {
      if (event.key === ACTIVITY_KEY && event.newValue !== null) receiveActivity(Number(event.newValue));
    }

    staySignedIn.current = recordActivity;
    if (channel) channel.onmessage = (event) => receiveActivity(event.data);
    else window.addEventListener("storage", onStorage);
    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onActivity, { passive: true });
    document.addEventListener("visibilitychange", scheduleIdle);
    window.addEventListener("pageshow", scheduleIdle);
    queueMicrotask(() => { if (staySignedIn.current === recordActivity) scheduleIdle(); });

    return () => {
      staySignedIn.current = null;
      channel?.close();
      window.removeEventListener("storage", onStorage);
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onActivity);
      document.removeEventListener("visibilitychange", scheduleIdle);
      window.removeEventListener("pageshow", scheduleIdle);
      clearTimeout(idleTimer);
    };
  }, [finishLock, flush, idleTimeoutMinutes, lastActivity]);

  const toast = "fixed right-3 z-30 flex max-w-[calc(100vw-24px)] items-center gap-3 rounded-md border px-4 py-3 shadow-sm";
  const button = "shrink-0 rounded border border-border-hairline px-3 py-1.5 font-medium transition-colors hover:bg-accent-wash disabled:opacity-50";

  return (
    <IdleLockContext.Provider value={{ lock: lockManually, busy, register }}>
      {!leaving && children}
      {warning && !leaving && (
        <aside data-idle-warning className={`${toast} bottom-3 border-accent-primary bg-accent-wash`}>
          <p role="status">Your workspace will lock in less than a minute.</p>
          <button type="button" className={button} onClick={() => staySignedIn.current?.()}>
            Stay signed in
          </button>
        </aside>
      )}
      {saveWarning && !leaving && (
        <aside className={`${toast} top-15 border-border-hairline bg-status-pending-fill text-status-pending-text`}>
          <p role="status">We couldn’t confirm that all your table edits were saved.</p>
          <button type="button" className={button} onClick={() => setSaveWarning(false)}>Dismiss</button>
        </aside>
      )}
      {lockError && unsaved.length === 0 && !leaving && (
        <div role="alert" className={`${toast} top-15 border-status-danger-border bg-status-danger-fill text-status-danger-text`}>
          Couldn’t lock the workspace. Try again.
        </div>
      )}
      <Dialog.Root open={unsaved.length > 0 && !leaving} onOpenChange={(open) => { if (!open && !busy) setUnsaved([]); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100vw-24px)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-border-hairline bg-bg-surface p-5">
            <Dialog.Title className="flex items-center gap-2 text-[15px] font-semibold">
              <LockKeyhole aria-hidden="true" size={16} strokeWidth={1.75} /> Unsaved edits
            </Dialog.Title>
            <Dialog.Description className="mt-2 text-text-muted">
              Some edits couldn’t be saved. Locking now may discard them.
            </Dialog.Description>
            <ul className="mt-2 list-disc space-y-1 ps-5">
              {unsaved.map((description, index) => <li key={index}>{description}</li>)}
            </ul>
            {lockError && <p role="alert" className="mt-3 text-status-danger-text">Couldn’t lock the workspace. Try again.</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Dialog.Close className={button} disabled={busy}>Cancel</Dialog.Close>
              <button type="button" className={button} disabled={busy} onClick={() => void lockManually()}>
                {busy ? "Working…" : "Retry Save"}
              </button>
              <button type="button" className={button} disabled={busy} onClick={() => void lockManually(true)}>Lock Anyway</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </IdleLockContext.Provider>
  );
}
