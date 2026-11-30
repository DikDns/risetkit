export type DocumentProviderLabel =
  | "Google Docs"
  | "OneDrive"
  | "Overleaf"
  | "GitHub"
  | "Figma"
  | "Notion"
  | "Link";

const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const WHITESPACE_OR_CONTROL_PATTERN = /[\u0000-\u001f\u007f\s]/;
const ZOTERO_ITEM_KEY_PATTERN = /^[A-Za-z0-9]{8}$/;
const SAFE_ZOTERO_HOSTS = new Set(["select", "open-pdf"]);
const SAFE_ZOTERO_PATH_PATTERN = /^\/[A-Za-z0-9/_-]*$/;
const UNSAFE_QUERY_CHARS_PATTERN = /[<>"'`]/;

type HostRule = {
  readonly label: Exclude<DocumentProviderLabel, "Link">;
  readonly matches: (hostname: string) => boolean;
};

function matchesDomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

const PROVIDER_RULES: readonly HostRule[] = [
  {
    label: "Google Docs",
    matches: (host) => matchesDomain(host, "docs.google.com"),
  },
  {
    label: "OneDrive",
    matches: (host) =>
      matchesDomain(host, "onedrive.live.com") ||
      matchesDomain(host, "1drv.ms") ||
      matchesDomain(host, "sharepoint.com"),
  },
  {
    label: "Overleaf",
    matches: (host) => matchesDomain(host, "overleaf.com"),
  },
  {
    label: "GitHub",
    matches: (host) => matchesDomain(host, "github.com"),
  },
  {
    label: "Figma",
    matches: (host) => matchesDomain(host, "figma.com"),
  },
  {
    label: "Notion",
    matches: (host) =>
      matchesDomain(host, "notion.so") || matchesDomain(host, "notion.site"),
  },
];

/**
 * Validates and normalizes an external URL to strictly `http:` or `https:`.
 * Returns `null` for empty, malformed, control-character, or non-HTTP(S) URLs
 * (such as `javascript:`, `data:`, `vbscript:`, or `file:`).
 */
export function toSafeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_PATTERN.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }

  if (!parsed.hostname) {
    return null;
  }

  return parsed.toString();
}

export function isSafeExternalUrl(raw: string | null | undefined): boolean {
  return toSafeExternalUrl(raw) !== null;
}

/**
 * Auto-labels a document URL into a known provider name or falls back to `"Link"`.
 * Rejects unsafe protocols before matching hosts.
 */
export function getProviderLabel(raw: string | null | undefined): DocumentProviderLabel {
  const safeUrl = toSafeExternalUrl(raw);
  if (!safeUrl) return "Link";

  const hostname = new URL(safeUrl).hostname.toLowerCase();
  for (const rule of PROVIDER_RULES) {
    if (rule.matches(hostname)) {
      return rule.label;
    }
  }
  return "Link";
}

export function formatOpenProviderLabel(raw: string | null | undefined): string {
  return `Open ${getProviderLabel(raw)}`;
}

/**
 * Validates a `zotero://` desktop URI (`zotero://select/...` or `zotero://open-pdf/...`).
 * Rejects non-zotero schemes, whitespace/control chars, and unexpected hosts or paths.
 */
export function toSafeZoteroUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || WHITESPACE_OR_CONTROL_PATTERN.test(trimmed)) return null;
  if (UNSAFE_QUERY_CHARS_PATTERN.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "zotero:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!SAFE_ZOTERO_HOSTS.has(host)) return null;
  if (!SAFE_ZOTERO_PATH_PATTERN.test(parsed.pathname)) return null;
  if (parsed.search && UNSAFE_QUERY_CHARS_PATTERN.test(parsed.search)) return null;
  if (parsed.hash && UNSAFE_QUERY_CHARS_PATTERN.test(parsed.hash)) return null;

  return `zotero://${host}${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function isSafeZoteroUrl(raw: string | null | undefined): boolean {
  return toSafeZoteroUrl(raw) !== null;
}

/**
 * Builds a safe `zotero://select/library/items/<KEY>` desktop link from an 8-char Zotero item key.
 */
export function buildZoteroDesktopUrl(
  zoteroKey: string | null | undefined,
  action: "select" | "open-pdf" = "select",
): string | null {
  if (!zoteroKey) return null;
  const trimmed = zoteroKey.trim();
  if (!ZOTERO_ITEM_KEY_PATTERN.test(trimmed)) return null;
  return toSafeZoteroUrl(`zotero://${action}/library/items/${trimmed}`);
}
