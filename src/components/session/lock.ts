export const FLUSH_TIMEOUT = 3_000;
export const FLUSH_WARNING_KEY = "risetkit_unsaved_flush_warning";
export const FLUSH_WARNING_VALUE = "1";

export type PendingEdit = { description: string; save: () => Promise<void> };
export type PendingFlush = { descriptions: () => string[]; result: Promise<string[]> };

export function safeNextPath(path?: string) {
  if (!path?.startsWith("/") || path.startsWith("//") || /[\\\r\n\t]/.test(path)) return "/dashboard";

  const origin = "https://risetkit.invalid";
  const url = new URL(path, origin);
  if (url.origin !== origin || /^\/(?:\/|%2f|%5c|login(?:\/|$))/i.test(url.pathname)) return "/dashboard";
  return url.pathname + url.search + url.hash;
}

export function flushPendingEdits(edits: PendingEdit[], timeoutMs = FLUSH_TIMEOUT) {
  const unsaved = new Set(edits);
  const descriptions = () => Array.from(unsaved, (edit) => edit.description);
  if (edits.length === 0) {
    return { descriptions, result: Promise.resolve<string[]>([]) };
  }

  const saves = Promise.allSettled(
    edits.map(async (edit) => {
      await edit.save();
      unsaved.delete(edit);
    }),
  );

  const result = new Promise<string[]>((resolve) => {
    const timeout = setTimeout(() => resolve(descriptions()), timeoutMs);
    void saves.then(() => {
      clearTimeout(timeout);
      resolve(descriptions());
    });
  });

  return { descriptions, result };
}
