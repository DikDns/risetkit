"use client";

import { createContext, useContext, useEffect } from "react";
import {
  FLUSH_TIMEOUT,
  FLUSH_WARNING_KEY,
  FLUSH_WARNING_VALUE,
  safeNextPath,
  type PendingEdit,
} from "@/components/session/lock";

export const UNSAVED_FLUSH_WARNING_KEY = FLUSH_WARNING_KEY;
export const UNSAVED_FLUSH_WARNING_VALUE = FLUSH_WARNING_VALUE;
export const UNSAVED_FLUSH_WARNING_MESSAGE =
  "One or more recent SOTA edits could not be confirmed saved before the session locked.";

export type SotaFlushHandler = {
  id: string;
  /** Human-readable cell label, e.g. `"Smith (2024) · Method"`. Never include draft text. */
  label: string;
  flush: () => Promise<void>;
};

export type SotaFlushOutcome = {
  ok: boolean;
  unsavedLabels: string[];
  timedOut: boolean;
};

export type SotaFlushRegistry = {
  register: (handler: SotaFlushHandler) => () => void;
  unregister: (id: string) => void;
  hasPending: () => boolean;
  listLabels: () => string[];
  toPendingEdits: () => PendingEdit[];
  flushAll: (timeoutMs?: number) => Promise<SotaFlushOutcome>;
};

type StorageWriter = Pick<Storage, "setItem">;
type StorageReader = Pick<Storage, "getItem" | "removeItem">;

export function buildLockedLoginUrl(currentPath?: string): string {
  const next = safeNextPath(currentPath);
  return `/login?${new URLSearchParams({ locked: "1", next }).toString()}`;
}

export function persistUnsavedFlushWarning(storage?: StorageWriter | null): void {
  try {
    const target = storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    target?.setItem(UNSAVED_FLUSH_WARNING_KEY, UNSAVED_FLUSH_WARNING_VALUE);
  } catch {
    // Storage may be blocked by browser privacy settings.
  }
}

export function consumeUnsavedFlushWarning(storage?: StorageReader | null): boolean {
  try {
    const target = storage ?? (typeof sessionStorage !== "undefined" ? sessionStorage : null);
    if (!target) return false;
    const value = target.getItem(UNSAVED_FLUSH_WARNING_KEY);
    if (value === UNSAVED_FLUSH_WARNING_VALUE || value === "true") {
      target.removeItem(UNSAVED_FLUSH_WARNING_KEY);
      return true;
    }
  } catch {
    // Storage may be blocked by browser privacy settings.
  }
  return false;
}

export function createSotaFlushRegistry(): SotaFlushRegistry {
  const handlers = new Map<string, SotaFlushHandler>();

  function register(handler: SotaFlushHandler): () => void {
    handlers.set(handler.id, handler);
    return () => {
      if (handlers.get(handler.id) === handler) {
        handlers.delete(handler.id);
      }
    };
  }

  function unregister(id: string): void {
    handlers.delete(id);
  }

  function hasPending(): boolean {
    return handlers.size > 0;
  }

  function listLabels(): string[] {
    return Array.from(handlers.values(), (handler) => handler.label);
  }

  function toPendingEdits(): PendingEdit[] {
    return Array.from(handlers.values(), (handler) => ({
      description: handler.label,
      save: async () => {
        await handler.flush();
        if (handlers.get(handler.id) === handler) {
          handlers.delete(handler.id);
        }
      },
    }));
  }

  async function flushAll(timeoutMs = FLUSH_TIMEOUT): Promise<SotaFlushOutcome> {
    const snapshot = Array.from(handlers.values());
    if (snapshot.length === 0) {
      return { ok: true, unsavedLabels: [], timedOut: false };
    }

    const pending = new Set<SotaFlushHandler>(snapshot);
    let settled = false;

    const allSaves = Promise.allSettled(
      snapshot.map(async (handler) => {
        await handler.flush();
        pending.delete(handler);
        if (handlers.get(handler.id) === handler) {
          handlers.delete(handler.id);
        }
      }),
    );

    return new Promise<SotaFlushOutcome>((resolve) => {
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const unsavedLabels = Array.from(pending, (item) => item.label);
        resolve({
          ok: unsavedLabels.length === 0,
          unsavedLabels,
          timedOut: unsavedLabels.length > 0,
        });
      }, timeoutMs);

      void allSaves.then(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const unsavedLabels = Array.from(pending, (item) => item.label);
        resolve({
          ok: unsavedLabels.length === 0,
          unsavedLabels,
          timedOut: false,
        });
      });
    });
  }

  return {
    register,
    unregister,
    hasPending,
    listLabels,
    toPendingEdits,
    flushAll,
  };
}

export type ForcedIdleLockOptions = {
  registry: SotaFlushRegistry;
  logout: () => Promise<unknown>;
  onRedirect: (loginUrl: string) => void;
  nextPath?: string;
  storage?: StorageWriter | null;
  timeoutMs?: number;
};

export type ForcedIdleLockResult = {
  locked: true;
  hadUnsaved: boolean;
  timedOut: boolean;
  loginUrl: string;
};

/**
 * Forced idle lock: attempts a bounded 3-second SOTA flush, then ALWAYS logs out
 * and redirects to `/login?locked=1&next=<relative-path>` without exposing draft text.
 */
export async function executeForcedIdleLock({
  registry,
  logout,
  onRedirect,
  nextPath,
  storage,
  timeoutMs = FLUSH_TIMEOUT,
}: ForcedIdleLockOptions): Promise<ForcedIdleLockResult> {
  const outcome = await registry.flushAll(timeoutMs);
  try {
    await logout();
  } catch {
    // Forced idle lock must still clear client view and redirect on schedule.
  }

  const hadUnsaved = !outcome.ok;
  if (hadUnsaved) {
    persistUnsavedFlushWarning(storage);
  }

  const loginUrl = buildLockedLoginUrl(nextPath);
  onRedirect(loginUrl);

  return {
    locked: true,
    hadUnsaved,
    timedOut: outcome.timedOut,
    loginUrl,
  };
}

export type ManualLockOptions = {
  registry: SotaFlushRegistry;
  logout: () => Promise<unknown>;
  onRedirect: (loginUrl: string) => void;
  nextPath?: string;
  storage?: StorageWriter | null;
  skipSave?: boolean;
  timeoutMs?: number;
};

export type ManualLockResult =
  | { locked: true; unsavedLabels: []; timedOut: false; loginUrl: string }
  | { locked: false; unsavedLabels: string[]; timedOut: boolean };

/**
 * Manual lock: attempts a bounded 3-second SOTA flush. If any pending edit fails or
 * times out, pauses lock and returns unsaved cell labels so the UI can offer Retry Save
 * or Lock Anyway. Never exposes draft text on `/login`.
 */
export async function executeManualLock({
  registry,
  logout,
  onRedirect,
  nextPath,
  storage,
  skipSave = false,
  timeoutMs = FLUSH_TIMEOUT,
}: ManualLockOptions): Promise<ManualLockResult> {
  if (!skipSave) {
    const outcome = await registry.flushAll(timeoutMs);
    if (!outcome.ok) {
      return {
        locked: false,
        unsavedLabels: outcome.unsavedLabels,
        timedOut: outcome.timedOut,
      };
    }
  }

  const hadUnsaved = skipSave && registry.hasPending();
  await logout();
  if (hadUnsaved) {
    persistUnsavedFlushWarning(storage);
  }

  const loginUrl = buildLockedLoginUrl(nextPath);
  onRedirect(loginUrl);

  return {
    locked: true,
    unsavedLabels: [],
    timedOut: false,
    loginUrl,
  };
}

export const SotaFlushRegistryContext = createContext<SotaFlushRegistry | null>(null);

export function useSotaFlushRegistry(): SotaFlushRegistry {
  const registry = useContext(SotaFlushRegistryContext);
  if (!registry) {
    throw new Error("useSotaFlushRegistry requires IdleLockProvider");
  }
  return registry;
}

export function useRegisterSotaFlush(handler: SotaFlushHandler | null): void {
  const registry = useSotaFlushRegistry();
  useEffect(() => {
    if (!handler) return;
    return registry.register(handler);
  }, [registry, handler]);
}
