export const FLUSH_TIMEOUT = 3_000;
export const FLUSH_WARNING_KEY = "unsavedFlushWarning";

export type PendingEdit = { description: string; save: () => Promise<void> };
export type PendingFlush = { descriptions: () => string[]; result: Promise<string[]> };

export function safeNextPath(path?: string) {
  if (!path?.startsWith("/") || path.startsWith("//") || /[\\\r\n\t]/.test(path)) return "/dashboard";

  const origin = "https://risetkit.invalid";
  const url = new URL(path, origin);
  if (url.origin !== origin || /^\/(?:\/|%2f|%5c|login(?:\/|$))/i.test(url.pathname)) return "/dashboard";
  return url.pathname + url.search + url.hash;
}

export function flushPendingEdits(edits: PendingEdit[]) {
  const unsaved = new Set(edits);
  const descriptions = () => Array.from(unsaved, (edit) => edit.description);
  const saves = Promise.allSettled(edits.map(async (edit) => {
    await edit.save();
    unsaved.delete(edit);
  }));
  const result = new Promise<string[]>((resolve) => {
    const timeout = setTimeout(() => resolve(descriptions()), FLUSH_TIMEOUT);
    void saves.then(() => {
      clearTimeout(timeout);
      resolve(descriptions());
    });
  });
  return { descriptions, result };
}
