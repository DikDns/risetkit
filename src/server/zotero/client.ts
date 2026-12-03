import { randomBytes } from "node:crypto";
import type {
  ZoteroClientConfig,
  ZoteroCollection,
  ZoteroCollectionItemsResponse,
  ZoteroDeletedItemsResponse,
  ZoteroDeletedResponse,
  ZoteroFetchFn,
  ZoteroItem,
  ZoteroKeyInfo,
  ZoteroPatchResult,
  ZoteroVersionsResponse,
} from "@/server/zotero/types";

const DEFAULT_ZOTERO_BASE_URL = "https://api.zotero.org";
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const DEFAULT_RETRY_AFTER_SECONDS = 10;
const MAX_PAGE_SIZE = 100;

export class ZoteroApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ZoteroApiError";
    this.status = status;
  }
}

export class ZoteroRateLimitError extends Error {
  readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(`Zotero rate limit exceeded. Retry after ${retryAfterSeconds}s.`);
    this.name = "ZoteroRateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class ZoteroTimeoutError extends Error {
  constructor() {
    super("Zotero API request timed out.");
    this.name = "ZoteroTimeoutError";
  }
}

function parsePositiveIntHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  const asDate = Date.parse(trimmed);
  if (!Number.isNaN(asDate)) {
    const diffSeconds = Math.ceil((asDate - Date.now()) / 1_000);
    return Math.max(1, diffSeconds);
  }
  return null;
}

function parseRetryAfter(headers: Headers): number {
  return (
    parsePositiveIntHeader(headers, "Retry-After") ??
    parsePositiveIntHeader(headers, "Backoff") ??
    DEFAULT_RETRY_AFTER_SECONDS
  );
}

function parseVersionHeader(headers: Headers): number {
  return parsePositiveIntHeader(headers, "Last-Modified-Version") ?? 0;
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError" || error.message.toLowerCase().includes("abort"))
  );
}

type KeyCurrentPayload = {
  userID?: number | string;
  username?: string;
  access?: {
    user?: {
      library?: boolean;
      write?: boolean;
    };
  };
};

type CreateMultiWriteResponse = {
  successful?: Record<string, ZoteroItem>;
  unchanged?: Record<string, ZoteroItem>;
  failed?: Record<string, { code?: number; message?: string }>;
};

export type ZoteroClient = {
  verifyKey(apiKey: string): Promise<ZoteroKeyInfo>;
  listCollections(userId: string, apiKey: string): Promise<ZoteroCollection[]>;
  fetchCollectionItems(
    userId: string,
    apiKey: string,
    options: {
      collectionKey?: string | null;
      sinceVersion?: number;
      start?: number;
      limit?: number;
    },
  ): Promise<ZoteroCollectionItemsResponse>;
  fetchVersions(userId: string, apiKey: string, collectionKey?: string | null): Promise<ZoteroVersionsResponse>;
  fetchTrash(
    userId: string,
    apiKey: string,
    options?: { sinceVersion?: number; start?: number; limit?: number },
  ): Promise<ZoteroCollectionItemsResponse>;
  fetchDeleted(userId: string, apiKey: string, sinceVersion: number): Promise<ZoteroDeletedItemsResponse>;
  fetchItem(userId: string, apiKey: string, itemKey: string): Promise<ZoteroItem | null>;
  createItem(
    userId: string,
    apiKey: string,
    payload: Record<string, unknown>,
    writeToken?: string,
  ): Promise<{ item: ZoteroItem; writeToken: string }>;
  patchItem(
    userId: string,
    apiKey: string,
    itemKey: string,
    expectedVersion: number,
    patchData: Record<string, unknown>,
  ): Promise<ZoteroPatchResult>;
  trashItem(userId: string, apiKey: string, itemKey: string, expectedVersion: number): Promise<ZoteroPatchResult>;
  searchItems(
    userId: string,
    apiKey: string,
    options: { query: string; collectionKey?: string; limit?: number },
  ): Promise<ZoteroItem[]>;
};

export function createZoteroClient(config: ZoteroClientConfig = {}): ZoteroClient {
  const baseUrl = (
    config.baseUrl ??
    process.env.ZOTERO_API_BASE_URL?.trim() ??
    DEFAULT_ZOTERO_BASE_URL
  ).replace(/\/+$/, "");
  const envTimeoutMs = Number(process.env.ZOTERO_REQUEST_TIMEOUT_MS);
  const requestTimeoutMs =
    config.requestTimeoutMs ??
    (Number.isFinite(envTimeoutMs) && envTimeoutMs > 0 ? envTimeoutMs : DEFAULT_REQUEST_TIMEOUT_MS);
  const fetchFn: ZoteroFetchFn = config.fetchFn ?? ((input, init) => globalThis.fetch(input, init));

  async function request(path: string, apiKey: string, init: RequestInit = {}): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
    const headers = new Headers(init.headers);
    headers.set("Zotero-API-Version", "3");
    headers.set("Zotero-API-Key", apiKey);
    headers.set("Accept", "application/json");

    try {
      return await fetchFn(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: init.signal ?? controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function verifyKey(apiKey: string): Promise<ZoteroKeyInfo> {
    let response: Response;
    try {
      response = await request("/keys/current", apiKey, { method: "GET" });
    } catch (error) {
      if (isAbortError(error)) throw new ZoteroTimeoutError();
      throw error;
    }
    if (response.status === 429) {
      throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
    }
    if (!response.ok) {
      throw new ZoteroApiError("Invalid Zotero API key.", response.status);
    }
    const body = (await response.json()) as KeyCurrentPayload;
    if (body.userID === undefined || body.userID === null || String(body.userID).trim() === "") {
      throw new ZoteroApiError("Zotero key response missing userID.", 502);
    }
    return {
      zoteroUserId: String(body.userID),
      zoteroUsername: typeof body.username === "string" && body.username.trim() ? body.username.trim() : null,
      hasLibrary: body.access?.user?.library === true,
      hasWrite: body.access?.user?.write === true,
    };
  }

  async function listCollections(userId: string, apiKey: string): Promise<ZoteroCollection[]> {
    const results: ZoteroCollection[] = [];
    let start = 0;

    while (true) {
      let response: Response;
      try {
        response = await request(
          `/users/${encodeURIComponent(userId)}/collections?start=${start}&limit=${MAX_PAGE_SIZE}`,
          apiKey,
          { method: "GET" },
        );
      } catch (error) {
        if (isAbortError(error)) throw new ZoteroTimeoutError();
        throw error;
      }

      if (response.status === 429) {
        throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
      }
      if (!response.ok) {
        throw new ZoteroApiError(`Failed to list Zotero collections (${response.status}).`, response.status);
      }

      const page = (await response.json()) as ZoteroCollection[];
      results.push(...page);

      const totalResults = parsePositiveIntHeader(response.headers, "Total-Results");
      start += page.length;
      if (page.length === 0 || (totalResults !== null ? start >= totalResults : page.length < MAX_PAGE_SIZE)) {
        break;
      }
    }

    return results;
  }

  async function fetchPaginatedItems(
    path: string,
    apiKey: string,
    options: { sinceVersion?: number; start?: number; limit?: number },
  ): Promise<ZoteroCollectionItemsResponse> {
    const start = options.start ?? 0;
    const limit = Math.min(Math.max(options.limit ?? 50, 1), MAX_PAGE_SIZE);
    const params = new URLSearchParams({
      start: String(start),
      limit: String(limit),
    });
    const headers: Record<string, string> = {};
    if (options.sinceVersion && options.sinceVersion > 0) {
      headers["If-Modified-Since-Version"] = String(options.sinceVersion);
    }

    let response: Response;
    try {
      response = await request(`${path}?${params.toString()}`, apiKey, { method: "GET", headers });
    } catch (error) {
      if (isAbortError(error)) return { status: "timeout" };
      throw error;
    }

    if (response.status === 304) {
      return {
        status: "not_modified",
        lastModifiedVersion: parseVersionHeader(response.headers) || options.sinceVersion || 0,
      };
    }
    if (response.status === 429) {
      return {
        status: "rate_limited",
        retryAfterSeconds: parseRetryAfter(response.headers),
      };
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Zotero item fetch failed (${response.status}).`, response.status);
    }

    const items = (await response.json()) as ZoteroItem[];
    const totalResults = parsePositiveIntHeader(response.headers, "Total-Results") ?? start + items.length;
    const backoffSeconds = parsePositiveIntHeader(response.headers, "Backoff");

    return {
      status: "ok",
      items,
      lastModifiedVersion: parseVersionHeader(response.headers),
      totalResults,
      backoffSeconds,
    };
  }

  async function fetchCollectionItems(
    userId: string,
    apiKey: string,
    options: { collectionKey?: string | null; sinceVersion?: number; start?: number; limit?: number },
  ): Promise<ZoteroCollectionItemsResponse> {
    const encodedUser = encodeURIComponent(userId);
    const isLibrary = !options.collectionKey || options.collectionKey === "__library__";
    const path = isLibrary
      ? `/users/${encodedUser}/items/top`
      : `/users/${encodedUser}/collections/${encodeURIComponent(options.collectionKey!)}/items/top`;
    return fetchPaginatedItems(path, apiKey, options);
  }

  async function fetchVersions(
    userId: string,
    apiKey: string,
    collectionKey?: string | null,
  ): Promise<ZoteroVersionsResponse> {
    const encodedUser = encodeURIComponent(userId);
    const isLibrary = !collectionKey || collectionKey === "__library__";
    const path = isLibrary
      ? `/users/${encodedUser}/items/top?format=versions`
      : `/users/${encodedUser}/collections/${encodeURIComponent(collectionKey)}/items/top?format=versions`;

    let response: Response;
    try {
      response = await request(path, apiKey, { method: "GET" });
    } catch (error) {
      if (isAbortError(error)) return { status: "timeout" };
      throw error;
    }

    if (response.status === 429) {
      return { status: "rate_limited", retryAfterSeconds: parseRetryAfter(response.headers) };
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to fetch Zotero versions (${response.status}).`, response.status);
    }

    const versions = (await response.json()) as Record<string, number>;
    return {
      status: "ok",
      versions,
      lastModifiedVersion: parseVersionHeader(response.headers),
    };
  }

  async function fetchTrash(
    userId: string,
    apiKey: string,
    options: { sinceVersion?: number; start?: number; limit?: number } = {},
  ): Promise<ZoteroCollectionItemsResponse> {
    return fetchPaginatedItems(`/users/${encodeURIComponent(userId)}/items/trash`, apiKey, options);
  }

  async function fetchDeleted(
    userId: string,
    apiKey: string,
    sinceVersion: number,
  ): Promise<ZoteroDeletedItemsResponse> {
    const path = `/users/${encodeURIComponent(userId)}/deleted?since=${Math.max(0, Math.floor(sinceVersion))}`;
    let response: Response;
    try {
      response = await request(path, apiKey, { method: "GET" });
    } catch (error) {
      if (isAbortError(error)) return { status: "timeout" };
      throw error;
    }

    if (response.status === 429) {
      return { status: "rate_limited", retryAfterSeconds: parseRetryAfter(response.headers) };
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to fetch deleted Zotero items (${response.status}).`, response.status);
    }

    const deleted = (await response.json()) as ZoteroDeletedResponse;
    return {
      status: "ok",
      deleted,
      lastModifiedVersion: parseVersionHeader(response.headers),
    };
  }

  async function fetchItem(userId: string, apiKey: string, itemKey: string): Promise<ZoteroItem | null> {
    let response: Response;
    try {
      response = await request(
        `/users/${encodeURIComponent(userId)}/items/${encodeURIComponent(itemKey)}`,
        apiKey,
        { method: "GET" },
      );
    } catch (error) {
      if (isAbortError(error)) throw new ZoteroTimeoutError();
      throw error;
    }

    if (response.status === 404) return null;
    if (response.status === 429) {
      throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to fetch Zotero item (${response.status}).`, response.status);
    }
    return (await response.json()) as ZoteroItem;
  }

  async function createItem(
    userId: string,
    apiKey: string,
    payload: Record<string, unknown>,
    providedWriteToken?: string,
  ): Promise<{ item: ZoteroItem; writeToken: string }> {
    const writeToken = providedWriteToken ?? randomBytes(16).toString("hex");
    let response: Response;
    try {
      response = await request(`/users/${encodeURIComponent(userId)}/items`, apiKey, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Zotero-Write-Token": writeToken,
        },
        body: JSON.stringify([payload]),
      });
    } catch (error) {
      if (isAbortError(error)) throw new ZoteroTimeoutError();
      throw error;
    }

    if (response.status === 429) {
      throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to create Zotero item (${response.status}).`, response.status);
    }

    const body = (await response.json()) as CreateMultiWriteResponse;
    const item = body.successful?.["0"] ?? body.unchanged?.["0"];
    if (!item) {
      const failure = body.failed?.["0"];
      throw new ZoteroApiError(
        failure?.message ?? "Zotero rejected item creation.",
        failure?.code ?? 400,
      );
    }
    return { item, writeToken };
  }

  async function patchItem(
    userId: string,
    apiKey: string,
    itemKey: string,
    expectedVersion: number,
    patchData: Record<string, unknown>,
  ): Promise<ZoteroPatchResult> {
    let response: Response;
    try {
      response = await request(
        `/users/${encodeURIComponent(userId)}/items/${encodeURIComponent(itemKey)}`,
        apiKey,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "If-Unmodified-Since-Version": String(expectedVersion),
          },
          body: JSON.stringify(patchData),
        },
      );
    } catch (error) {
      if (isAbortError(error)) throw new ZoteroTimeoutError();
      throw error;
    }

    if (response.status === 412) {
      const remoteItem = await fetchItem(userId, apiKey, itemKey);
      return { status: "conflict_412", remoteItem };
    }
    if (response.status === 429) {
      throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to update Zotero item (${response.status}).`, response.status);
    }

    return {
      status: "ok",
      zoteroVersion: parseVersionHeader(response.headers) || expectedVersion + 1,
    };
  }

  async function trashItem(
    userId: string,
    apiKey: string,
    itemKey: string,
    expectedVersion: number,
  ): Promise<ZoteroPatchResult> {
    return patchItem(userId, apiKey, itemKey, expectedVersion, { deleted: 1 });
  }

  async function searchItems(
    userId: string,
    apiKey: string,
    options: { query: string; collectionKey?: string; limit?: number },
  ): Promise<ZoteroItem[]> {
    const encodedUser = encodeURIComponent(userId);
    const limit = Math.min(Math.max(options.limit ?? 20, 1), 50);
    const params = new URLSearchParams({
      q: options.query,
      limit: String(limit),
    });
    const path = options.collectionKey
      ? `/users/${encodedUser}/collections/${encodeURIComponent(options.collectionKey)}/items/top`
      : `/users/${encodedUser}/items/top`;

    let response: Response;
    try {
      response = await request(`${path}?${params.toString()}`, apiKey, { method: "GET" });
    } catch (error) {
      if (isAbortError(error)) throw new ZoteroTimeoutError();
      throw error;
    }

    if (response.status === 429) {
      throw new ZoteroRateLimitError(parseRetryAfter(response.headers));
    }
    if (!response.ok) {
      throw new ZoteroApiError(`Failed to search Zotero items (${response.status}).`, response.status);
    }
    return (await response.json()) as ZoteroItem[];
  }

  return {
    verifyKey,
    listCollections,
    fetchCollectionItems,
    fetchVersions,
    fetchTrash,
    fetchDeleted,
    fetchItem,
    createItem,
    patchItem,
    trashItem,
    searchItems,
  };
}
