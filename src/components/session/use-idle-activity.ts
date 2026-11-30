"use client";

import { useCallback, useEffect, useRef, type RefObject } from "react";
import { api } from "@/trpc/client";
import { FLUSH_TIMEOUT, type PendingFlush } from "@/components/session/lock";

const ACTIVITY_KEY = "risetkit_activity";
const PING_INTERVAL_MS = 61_000;
const WARNING_THRESHOLD_MS = 60_000;
const POINTER_MOVE_THROTTLE_MS = 1_000;
const ACTIVITY_EVENTS = ["keydown", "pointerdown", "pointermove", "wheel"] as const;

type IdleActivityOptions = {
  lastActivity: number;
  idleTimeoutMinutes: number;
  isLeaving: RefObject<boolean>;
  isLoggingOut: () => boolean;
  onPreFlush: () => PendingFlush;
  onWarningChange: (visible: boolean) => void;
  onIdleExpire: (hasUnsavedEdits: boolean) => void;
};

function openActivityChannel(): BroadcastChannel | undefined {
  try {
    return new BroadcastChannel(ACTIVITY_KEY);
  } catch {
    // Use storage events when BroadcastChannel is unavailable.
    return undefined;
  }
}

function broadcastActivity(channel: BroadcastChannel | undefined, at: number) {
  if (channel) {
    channel.postMessage(at);
    return;
  }
  try {
    localStorage.setItem(ACTIVITY_KEY, String(at));
  } catch {
    // This tab can still track its own activity.
  }
}

function nextCheckDelay(remaining: number): number {
  const nextThreshold =
    remaining > WARNING_THRESHOLD_MS
      ? WARNING_THRESHOLD_MS
      : remaining > FLUSH_TIMEOUT
        ? FLUSH_TIMEOUT
        : 0;
  return remaining - nextThreshold;
}

export function useIdleActivity({
  lastActivity,
  idleTimeoutMinutes,
  isLeaving,
  isLoggingOut,
  onPreFlush,
  onWarningChange,
  onIdleExpire,
}: IdleActivityOptions) {
  const latestActivity = useRef(lastActivity);
  const staySignedInRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const channel = openActivityChannel();
    const timeoutMs = idleTimeoutMinutes * 60_000;
    latestActivity.current = Math.max(latestActivity.current, lastActivity);
    let lastPing = lastActivity;
    let lastEvent = 0;
    let idleTimer: ReturnType<typeof setTimeout>;
    let idleFlush: PendingFlush | undefined;

    function scheduleIdle() {
      clearTimeout(idleTimer);
      if (!timeoutMs || isLeaving.current) return;
      const remaining = latestActivity.current + timeoutMs - Date.now();
      if (remaining <= 0) {
        const pending = idleFlush ?? onPreFlush();
        onIdleExpire(pending.descriptions().length > 0);
        return;
      }

      onWarningChange(remaining <= WARNING_THRESHOLD_MS);
      if (remaining <= FLUSH_TIMEOUT) idleFlush ??= onPreFlush();
      idleTimer = setTimeout(scheduleIdle, nextCheckDelay(remaining));
    }

    function receiveActivity(at: unknown) {
      if (typeof at !== "number" || !Number.isFinite(at) || at > Date.now() || at <= latestActivity.current) return;
      latestActivity.current = at;
      idleFlush = undefined;
      scheduleIdle();
    }

    function recordActivity() {
      if (isLeaving.current) return;
      if (timeoutMs && Date.now() >= latestActivity.current + timeoutMs) {
        scheduleIdle();
        return;
      }
      const at = Date.now();
      receiveActivity(at);
      if (at - lastPing >= PING_INTERVAL_MS && !isLoggingOut()) {
        lastPing = at;
        void api.auth.ping.mutate().catch(() => {});
      }
      broadcastActivity(channel, at);
    }

    function onActivity(event: Event) {
      if (!event.isTrusted) return;
      if (event.target instanceof Element && event.target.closest("[data-idle-warning]")) return;
      const now = Date.now();
      if (event.type === "pointermove" && now - lastEvent < POINTER_MOVE_THROTTLE_MS) return;
      lastEvent = now;
      recordActivity();
    }

    function onStorage(event: StorageEvent) {
      if (event.key === ACTIVITY_KEY && event.newValue !== null) {
        receiveActivity(Number(event.newValue));
      }
    }

    staySignedInRef.current = recordActivity;
    if (channel) {
      channel.onmessage = (event) => receiveActivity(event.data);
    } else {
      window.addEventListener("storage", onStorage);
    }
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }
    document.addEventListener("visibilitychange", scheduleIdle);
    window.addEventListener("pageshow", scheduleIdle);
    queueMicrotask(() => {
      if (staySignedInRef.current === recordActivity) scheduleIdle();
    });

    return () => {
      staySignedInRef.current = null;
      channel?.close();
      window.removeEventListener("storage", onStorage);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
      document.removeEventListener("visibilitychange", scheduleIdle);
      window.removeEventListener("pageshow", scheduleIdle);
      clearTimeout(idleTimer);
    };
  }, [idleTimeoutMinutes, isLeaving, isLoggingOut, lastActivity, onIdleExpire, onPreFlush, onWarningChange]);

  return useCallback(() => {
    staySignedInRef.current?.();
  }, []);
}
