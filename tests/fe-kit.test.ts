import { describe, expect, it, vi } from "vitest";
import {
  buildLockedLoginUrl,
  consumeUnsavedFlushWarning,
  createSotaFlushRegistry,
  executeForcedIdleLock,
  executeManualLock,
  UNSAVED_FLUSH_WARNING_KEY,
  UNSAVED_FLUSH_WARNING_MESSAGE,
  UNSAVED_FLUSH_WARNING_VALUE,
} from "@/components/session/sota-flush-registry";
import { parseMarkdownBlocks, renderMarkdownToHtml } from "@/lib/markdown";
import {
  buildZoteroDesktopUrl,
  formatOpenProviderLabel,
  getProviderLabel,
  isSafeExternalUrl,
  isSafeZoteroUrl,
  toSafeExternalUrl,
  toSafeZoteroUrl,
} from "@/lib/provider-label";

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

describe("provider-label", () => {
  it("auto-labels supported document providers and falls back to Link", () => {
    expect(getProviderLabel("https://docs.google.com/document/d/12345/edit")).toBe("Google Docs");
    expect(getProviderLabel("https://onedrive.live.com/edit.aspx?resid=123")).toBe("OneDrive");
    expect(getProviderLabel("https://1drv.ms/w/s!example")).toBe("OneDrive");
    expect(getProviderLabel("https://university.sharepoint.com/sites/lab/doc.docx")).toBe("OneDrive");
    expect(getProviderLabel("https://www.overleaf.com/project/654321")).toBe("Overleaf");
    expect(getProviderLabel("https://github.com/org/rainfall-forecast-ml")).toBe("GitHub");
    expect(getProviderLabel("https://www.figma.com/design/abc123/Workspace")).toBe("Figma");
    expect(getProviderLabel("https://www.notion.so/Research-Notes-123")).toBe("Notion");
    expect(getProviderLabel("https://lab.notion.site/Public-Spec-456")).toBe("Notion");
    expect(getProviderLabel("https://arxiv.org/abs/2401.00001")).toBe("Link");
    expect(formatOpenProviderLabel("https://www.overleaf.com/project/1")).toBe("Open Overleaf");
    expect(formatOpenProviderLabel("https://example.org/paper.pdf")).toBe("Open Link");
  });

  it("allows http/https external URLs and rejects javascript/data/vbscript/file XSS URLs", () => {
    expect(isSafeExternalUrl("https://docs.google.com/document/d/abc")).toBe(true);
    expect(isSafeExternalUrl("http://localhost:3000/paper")).toBe(true);

    const unsafeUrls = [
      "javascript:alert(1)",
      "  JAVASCRIPT:alert(1)  ",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "https://docs.google.com/\u0000evil",
      "not a url",
      "",
      null,
      undefined,
    ];

    for (const candidate of unsafeUrls) {
      expect(toSafeExternalUrl(candidate)).toBeNull();
      expect(isSafeExternalUrl(candidate)).toBe(false);
      expect(getProviderLabel(candidate)).toBe("Link");
    }
  });

  it("validates and builds safe zotero:// desktop URLs", () => {
    expect(toSafeZoteroUrl("zotero://select/library/items/ABCD1234")).toBe(
      "zotero://select/library/items/ABCD1234",
    );
    expect(toSafeZoteroUrl("zotero://open-pdf/library/items/ABCD1234?page=4")).toBe(
      "zotero://open-pdf/library/items/ABCD1234?page=4",
    );
    expect(buildZoteroDesktopUrl("ABCD1234")).toBe("zotero://select/library/items/ABCD1234");
    expect(buildZoteroDesktopUrl("ABCD1234", "open-pdf")).toBe(
      "zotero://open-pdf/library/items/ABCD1234",
    );

    const unsafeZoteroUrls = [
      "javascript:alert(1)",
      "https://www.zotero.org/groups/123",
      "zotero://evil/items/ABCD1234",
      "zotero://select/library/items/ABCD1234?q=<script>",
      "zotero://select/library/items/ABCD1234 with spaces",
      "",
    ];
    for (const candidate of unsafeZoteroUrls) {
      expect(isSafeZoteroUrl(candidate)).toBe(false);
    }

    expect(buildZoteroDesktopUrl("short")).toBeNull();
    expect(buildZoteroDesktopUrl("../12345")).toBeNull();
  });
});

describe("markdown", () => {
  it("renders standard headings, emphasis, code, lists, blockquotes, and safe links", () => {
    const source = [
      "# Research Summary",
      "",
      "Tested **Transformer** and *LSTM* on `rainfall_dataset_v2` with [paper link](https://arxiv.org/abs/2401.00001).",
      "",
      "> Focus on seasonal ablation first.",
      "",
      "- Compare baseline RMSE",
      "- Verify citation metadata",
      "",
      "1. Prepare folds",
      "2. Run evaluation",
      "",
      "```ts",
      "const score = computeRmse(pred, truth);",
      "```",
    ].join("\n");

    const html = renderMarkdownToHtml(source);
    expect(html).toContain("<h1>Research Summary</h1>");
    expect(html).toContain("<strong>Transformer</strong>");
    expect(html).toContain("<em>LSTM</em>");
    expect(html).toContain("<code>rainfall_dataset_v2</code>");
    expect(html).toContain(
      '<a href="https://arxiv.org/abs/2401.00001" target="_blank" rel="noopener noreferrer">paper link</a>',
    );
    expect(html).toContain("<blockquote><p>Focus on seasonal ablation first.</p></blockquote>");
    expect(html).toContain("<ul><li>Compare baseline RMSE</li><li>Verify citation metadata</li></ul>");
    expect(html).toContain("<ol><li>Prepare folds</li><li>Run evaluation</li></ol>");
    expect(html).toContain('<pre><code class="language-ts">const score = computeRmse(pred, truth);</code></pre>');
  });

  it("does not break snake_case words when parsing italic underscores", () => {
    const html = renderMarkdownToHtml("Column key is paper_reference_id and _emphasized_ text.");
    expect(html).toContain("paper_reference_id");
    expect(html).toContain("<em>emphasized</em>");
  });

  it("neutralizes XSS vectors including script tags, img onerror, svg onload, and javascript links", () => {
    const xssPayload = [
      '<script>alert("xss")</script>',
      '<img src=x onerror=alert(1)>',
      '<svg onload="alert(2)">',
      "[Click me](javascript:alert(3))",
      "[Data link](data:text/html,<script>alert(4)</script>)",
      "[Mixed](JaVaScRiPt:alert(5))",
      "```html",
      "<script>alert(6)</script>",
      "```",
    ].join("\n\n");

    const html = renderMarkdownToHtml(xssPayload);

    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("<a ");
    expect(html).not.toMatch(/href\s*=\s*["']?\s*javascript:/i);
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("<p>Click me</p>");
    expect(html).toContain("<p>Data link</p>");
    expect(html).toContain("<p>Mixed</p>");

    const blocks = parseMarkdownBlocks("[Bad](javascript:alert(1))");
    expect(blocks).toEqual([
      { type: "paragraph", children: [{ type: "text", value: "Bad" }] },
    ]);
  });
});

describe("bounded 3-second SOTA flush and session lock", () => {
  it("forced idle lock always locks after 3s timeout, hides draft text, and stores only non-sensitive warning flag", async () => {
    vi.useFakeTimers();
    try {
      const registry = createSotaFlushRegistry();
      const storage = createMemoryStorage();
      const logout = vi.fn(async () => {});
      const redirects: string[] = [];

      registry.register({
        id: "row-1:method",
        label: "Smith (2024) · Method",
        flush: async () => {},
      });
      registry.register({
        id: "row-2:results",
        label: "Lee (2025) · Key Results",
        flush: async () => {
          throw new Error("Network unavailable");
        },
      });
      registry.register({
        id: "row-3:gap",
        label: "Patel (2023) · Gap",
        flush: () => new Promise(() => {}),
      });

      const lockPromise = executeForcedIdleLock({
        registry,
        logout,
        onRedirect: (url) => redirects.push(url),
        nextPath: "/research/rainfall-forecast-ml/papers/p1?tab=sota",
        storage,
      });

      await vi.advanceTimersByTimeAsync(3_000);
      const result = await lockPromise;

      expect(result.locked).toBe(true);
      expect(result.hadUnsaved).toBe(true);
      expect(result.timedOut).toBe(true);
      expect(logout).toHaveBeenCalledTimes(1);
      expect(redirects).toEqual([
        buildLockedLoginUrl("/research/rainfall-forecast-ml/papers/p1?tab=sota"),
      ]);
      expect(redirects[0]).toContain("/login?locked=1&next=");
      expect(redirects[0]).not.toContain("Smith");
      expect(redirects[0]).not.toContain("Patel");

      // Storage contains ONLY the non-sensitive boolean flag ("1")
      expect(Array.from(storage.store.entries())).toEqual([
        [UNSAVED_FLUSH_WARNING_KEY, UNSAVED_FLUSH_WARNING_VALUE],
      ]);
      expect(UNSAVED_FLUSH_WARNING_KEY).toBe("risetkit_unsaved_flush_warning");
      expect(UNSAVED_FLUSH_WARNING_MESSAGE).toBe(
        "One or more recent SOTA edits could not be confirmed saved before the session locked.",
      );

      // Consuming post-reauth warning returns true once and clears storage
      expect(consumeUnsavedFlushWarning(storage)).toBe(true);
      expect(consumeUnsavedFlushWarning(storage)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forced idle lock completes cleanly without warning flag when all SOTA edits flush in time", async () => {
    const registry = createSotaFlushRegistry();
    const storage = createMemoryStorage();
    const logout = vi.fn(async () => {});
    const redirects: string[] = [];

    registry.register({
      id: "row-1:method",
      label: "Smith (2024) · Method",
      flush: async () => {},
    });

    const result = await executeForcedIdleLock({
      registry,
      logout,
      onRedirect: (url) => redirects.push(url),
      nextPath: "/dashboard",
      storage,
    });

    expect(result.locked).toBe(true);
    expect(result.hadUnsaved).toBe(false);
    expect(storage.store.size).toBe(0);
    expect(logout).toHaveBeenCalledTimes(1);
    expect(redirects).toEqual(["/login?locked=1&next=%2Fdashboard"]);
  });

  it("manual lock pauses with unsaved cell labels on failure/timeout, then succeeds on Retry Save or Lock Anyway", async () => {
    vi.useFakeTimers();
    try {
      const registry = createSotaFlushRegistry();
      const storage = createMemoryStorage();
      const logout = vi.fn(async () => {});
      const redirects: string[] = [];

      let shouldFail = true;
      registry.register({
        id: "row-1:method",
        label: "Smith (2024) · Method",
        flush: async () => {
          if (shouldFail) throw new Error("Temporary conflict");
        },
      });
      registry.register({
        id: "row-2:dataset",
        label: "Chen (2024) · Dataset",
        flush: async () => {},
      });

      // Attempt 1: fails -> pauses lock and reports only failed cell label
      const firstAttempt = await executeManualLock({
        registry,
        logout,
        onRedirect: (url) => redirects.push(url),
        nextPath: "/research/clinical-nlp-extract/papers/p2",
        storage,
      });

      expect(firstAttempt).toEqual({
        locked: false,
        unsavedLabels: ["Smith (2024) · Method"],
        timedOut: false,
      });
      expect(logout).not.toHaveBeenCalled();
      expect(redirects).toHaveLength(0);
      expect(storage.store.size).toBe(0);

      // Attempt 2 (Retry Save): succeeds -> locks cleanly without warning flag
      shouldFail = false;
      const retryAttempt = await executeManualLock({
        registry,
        logout,
        onRedirect: (url) => redirects.push(url),
        nextPath: "/research/clinical-nlp-extract/papers/p2",
        storage,
      });

      expect(retryAttempt.locked).toBe(true);
      expect(logout).toHaveBeenCalledTimes(1);
      expect(redirects).toEqual([
        "/login?locked=1&next=%2Fresearch%2Fclinical-nlp-extract%2Fpapers%2Fp2",
      ]);
      expect(storage.store.size).toBe(0);

      // Separate Lock Anyway flow with hanging edit
      const registry2 = createSotaFlushRegistry();
      const storage2 = createMemoryStorage();
      const logout2 = vi.fn(async () => {});
      const redirects2: string[] = [];

      registry2.register({
        id: "row-9:derivation",
        label: "Alvarez (2025) · Derivation",
        flush: () => new Promise(() => {}),
      });

      const timedOutAttemptPromise = executeManualLock({
        registry: registry2,
        logout: logout2,
        onRedirect: (url) => redirects2.push(url),
        nextPath: "/research/rainfall-forecast-ml/papers/p1",
        storage: storage2,
      });
      await vi.advanceTimersByTimeAsync(3_000);
      const timedOutAttempt = await timedOutAttemptPromise;

      expect(timedOutAttempt).toEqual({
        locked: false,
        unsavedLabels: ["Alvarez (2025) · Derivation"],
        timedOut: true,
      });
      expect(logout2).not.toHaveBeenCalled();

      // User clicks "Lock Anyway" -> locks without exposing draft text, stores warning flag
      const lockAnyway = await executeManualLock({
        registry: registry2,
        logout: logout2,
        onRedirect: (url) => redirects2.push(url),
        nextPath: "/research/rainfall-forecast-ml/papers/p1",
        storage: storage2,
        skipSave: true,
      });

      expect(lockAnyway.locked).toBe(true);
      expect(logout2).toHaveBeenCalledTimes(1);
      expect(redirects2).toEqual([
        "/login?locked=1&next=%2Fresearch%2Frainfall-forecast-ml%2Fpapers%2Fp1",
      ]);
      expect(storage2.getItem(UNSAVED_FLUSH_WARNING_KEY)).toBe(UNSAVED_FLUSH_WARNING_VALUE);
    } finally {
      vi.useRealTimers();
    }
  });
});
