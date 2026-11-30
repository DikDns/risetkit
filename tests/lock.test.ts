import { expect, it, vi } from "vitest";
import { flushPendingEdits, safeNextPath } from "@/components/session/lock";

it("keeps local return paths and rejects ambiguous redirects", () => {
  expect(safeNextPath("/dashboard?status=all#results")).toBe("/dashboard?status=all#results");
  const unsafePaths = [
    "//other.test/a",
    "/\\other.test/a",
    "/%2fother.test",
    "/a/..//other.test",
    "https://other.test",
    "/login?next=/dashboard",
  ];
  for (const unsafe of unsafePaths) {
    expect(safeNextPath(unsafe)).toBe("/dashboard");
  }
});

it("runs all saves together and reports only failed or unfinished edits after three seconds", async () => {
  vi.useFakeTimers();
  try {
    const flush = flushPendingEdits([
      { description: "Saved", save: async () => {} },
      { description: "Failed", save: async () => { throw new Error("Save failed"); } },
      { description: "Still pending", save: () => new Promise(() => {}) },
    ]);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await flush.result).toEqual(["Failed", "Still pending"]);
  } finally {
    vi.useRealTimers();
  }
});
