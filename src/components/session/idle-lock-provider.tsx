"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "@/trpc/client";
import {
  FLUSH_TIMEOUT,
  FLUSH_WARNING_KEY,
  flushPendingEdits,
  safeNextPath,
  type PendingEdit,
  type PendingFlush,
} from "@/components/session/lock";
import { SessionLockOverlays } from "@/components/session/lock-overlays";
import { useIdleActivity } from "@/components/session/use-idle-activity";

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

function consumeFlushWarning(): boolean {
  try {
    if (sessionStorage.getItem(FLUSH_WARNING_KEY) === "true") {
      sessionStorage.removeItem(FLUSH_WARNING_KEY);
      return true;
    }
  } catch {
    // Storage may be blocked by browser settings.
  }
  return false;
}

function persistFlushWarning() {
  try {
    sessionStorage.setItem(FLUSH_WARNING_KEY, "true");
  } catch {
    // Storage may be blocked by browser settings.
  }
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
  const flushInProgress = useRef<PendingFlush | null>(null);
  const manualLockInProgress = useRef(false);
  const logoutInProgress = useRef<ReturnType<typeof api.auth.logout.mutate> | null>(null);
  const isLeaving = useRef(false);

  const register = useCallback((edit: PendingEdit) => {
    handlers.current.add(edit);
    return () => {
      handlers.current.delete(edit);
    };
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

    if (hasUnsavedEdits) persistFlushWarning();
    const next = safeNextPath(location.pathname + location.search + location.hash);
    location.replace(`/login?${new URLSearchParams({ locked: "1", next })}`);
  }, []);

  const lockManually = useCallback(async (skipSave = false) => {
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
  }, [finishLock, flush]);

  useEffect(() => {
    if (consumeFlushWarning()) {
      queueMicrotask(() => setSaveWarning(true));
    }
  }, []);

  const isLoggingOut = useCallback(() => logoutInProgress.current !== null, []);
  const handleIdleExpire = useCallback((hasUnsavedEdits: boolean) => {
    void finishLock(true, hasUnsavedEdits);
  }, [finishLock]);

  const staySignedIn = useIdleActivity({
    lastActivity,
    idleTimeoutMinutes,
    isLeaving,
    isLoggingOut,
    onPreFlush: flush,
    onWarningChange: setWarning,
    onIdleExpire: handleIdleExpire,
  });

  return (
    <IdleLockContext.Provider value={{ lock: () => void lockManually(), busy, register }}>
      {!leaving && children}
      {!leaving && (
        <SessionLockOverlays
          idleWarning={warning}
          saveWarning={saveWarning}
          lockError={lockError}
          unsaved={unsaved}
          busy={busy}
          onStaySignedIn={staySignedIn}
          onDismissSaveWarning={() => setSaveWarning(false)}
          onCloseUnsaved={() => setUnsaved([])}
          onRetrySave={() => void lockManually()}
          onLockAnyway={() => void lockManually(true)}
        />
      )}
    </IdleLockContext.Provider>
  );
}
