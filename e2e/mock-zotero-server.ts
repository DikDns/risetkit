import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { URL } from "node:url";

const PORT = Number(process.env.MOCK_ZOTERO_PORT || "3106");
const VALID_USER_ID = "554433";
const VALID_USERNAME = "e2e_scholar";
const OTHER_USER_ID = "999999";
const OTHER_USERNAME = "other_scholar";

type MockZoteroCreator = {
  creatorType: string;
  firstName?: string;
  lastName?: string;
};

type MockZoteroTag = {
  tag: string;
};

type MockZoteroItem = {
  key: string;
  version: number;
  links: { alternate: { href: string; type: string } };
  data: {
    key: string;
    version: number;
    itemType: string;
    title: string;
    creators: MockZoteroCreator[];
    date: string;
    publicationTitle?: string;
    proceedingsTitle?: string;
    DOI?: string;
    url?: string;
    abstractNote?: string;
    tags: MockZoteroTag[];
    collections: string[];
    deleted?: boolean | number;
  };
};

type FaultRule = {
  matchStart?: number;
  status?: number;
  retryAfter?: number;
  delayMs?: number;
};

type MockCollection = {
  key: string;
  version: number;
  data: {
    key: string;
    name: string;
    parentCollection: string | false;
    version: number;
  };
  meta: {
    numCollections: number;
    numItems: number;
  };
};

function createInitialItems(): MockZoteroItem[] {
  return [
    {
      key: "ZOT00001",
      version: 10,
      links: {
        alternate: {
          href: "https://www.zotero.org/e2e_scholar/items/ZOT00001",
          type: "text/html",
        },
      },
      data: {
        key: "ZOT00001",
        version: 10,
        itemType: "journalArticle",
        title: "Convective Precipitation Nowcasting via Radar Echo Attention",
        creators: [{ creatorType: "author", firstName: "Maya", lastName: "Patel" }],
        date: "2025-03-14",
        publicationTitle: "Journal of Hydrometeorology",
        DOI: "10.1000/rain.2025.01",
        url: "https://example.org/papers/rain-01",
        abstractNote: "Radar echo attention baseline abstract.",
        tags: [{ tag: "nowcasting" }, { tag: "radar" }],
        collections: ["COL00001"],
      },
    },
    {
      key: "ZOT00002",
      version: 10,
      links: {
        alternate: {
          href: "https://www.zotero.org/e2e_scholar/items/ZOT00002",
          type: "text/html",
        },
      },
      data: {
        key: "ZOT00002",
        version: 10,
        itemType: "conferencePaper",
        title: "Graph Neural Fields for Monsoon Basin Calibration",
        creators: [{ creatorType: "author", firstName: "Liam", lastName: "Tanaka" }],
        date: "2024-11-05",
        proceedingsTitle: "NeurIPS Climate Workshop",
        DOI: "10.1000/rain.2024.02",
        abstractNote: "Monsoon basin graph calibration benchmark.",
        tags: [{ tag: "gnn" }],
        collections: ["COL00001"],
      },
    },
    {
      key: "ZOT00003",
      version: 10,
      links: {
        alternate: {
          href: "https://www.zotero.org/e2e_scholar/items/ZOT00003",
          type: "text/html",
        },
      },
      data: {
        key: "ZOT00003",
        version: 10,
        itemType: "journalArticle",
        title: "Quantile Residual Ensembles for Sub-Hourly Rainfall",
        creators: [{ creatorType: "author", firstName: "Nora", lastName: "Alvarez" }],
        date: "2023-08-20",
        publicationTitle: "Water Resources Research",
        DOI: "10.1000/rain.2023.03",
        abstractNote: "Quantile ensembles for extreme rainfall.",
        tags: [{ tag: "ensemble" }],
        collections: ["COL00001"],
      },
    },
  ];
}

let collectionVersion = 10;
let collections: MockCollection[] = [
  {
    key: "COL00001",
    version: 10,
    data: {
      key: "COL00001",
      name: "Rainfall Lit",
      parentCollection: false,
      version: 10,
    },
    meta: { numCollections: 0, numItems: 3 },
  },
];
let items: MockZoteroItem[] = createInitialItems();
let faultQueue: FaultRule[] = [];
let createCounter = 10;

function resetState() {
  collectionVersion = 10;
  collections = [
    {
      key: "COL00001",
      version: 10,
      data: {
        key: "COL00001",
        name: "Rainfall Lit",
        parentCollection: false,
        version: 10,
      },
      meta: { numCollections: 0, numItems: 3 },
    },
  ];
  items = createInitialItems();
  faultQueue = [];
  createCounter = 10;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Last-Modified-Version": String(collectionVersion),
    ...extraHeaders,
  });
  res.end(JSON.stringify(body));
}

function verifyApiKeyHeader(req: IncomingMessage): { userID: string; username: string } | null {
  const key = req.headers["zotero-api-key"];
  if (key === "zotero-e2e-key-valid-1234") {
    return { userID: VALID_USER_ID, username: VALID_USERNAME };
  }
  if (key === "zotero-e2e-key-other-9999") {
    return { userID: OTHER_USER_ID, username: OTHER_USERNAME };
  }
  return null;
}

function popMatchingFault(start: number): FaultRule | null {
  const idx = faultQueue.findIndex(
    (rule) => rule.matchStart === undefined || rule.matchStart === start,
  );
  if (idx === -1) return null;
  const [matched] = faultQueue.splice(idx, 1);
  return matched ?? null;
}

async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/__admin/health") {
    sendJson(res, 200, { ok: true, collectionVersion, itemCount: items.length });
    return;
  }

  if (req.method === "POST" && pathname === "/__admin/reset") {
    resetState();
    sendJson(res, 200, { ok: true });
    return;
  }

  if (req.method === "POST" && pathname === "/__admin/faults") {
    const body = (await readJsonBody(req)) as { faults?: FaultRule[] };
    faultQueue = Array.isArray(body.faults) ? body.faults : [];
    sendJson(res, 200, { ok: true, queued: faultQueue.length });
    return;
  }

  if (req.method === "POST" && pathname === "/__admin/bump-remote") {
    const body = (await readJsonBody(req)) as {
      key: string;
      title?: string;
      version?: number;
      date?: string;
    };
    const item = items.find((entry) => entry.key === body.key);
    if (!item) {
      sendJson(res, 404, { error: "Item not found" });
      return;
    }
    const nextVersion = body.version ?? item.version + 5;
    item.version = nextVersion;
    item.data.version = nextVersion;
    if (body.title !== undefined) item.data.title = body.title;
    if (body.date !== undefined) item.data.date = body.date;
    collectionVersion = Math.max(collectionVersion + 1, nextVersion);
    sendJson(res, 200, { ok: true, key: item.key, version: item.version, title: item.data.title });
    return;
  }

  if (req.method === "GET" && pathname === "/keys/current") {
    const auth = verifyApiKeyHeader(req);
    if (!auth) {
      sendJson(res, 403, { error: "Invalid Zotero API key" });
      return;
    }
    sendJson(res, 200, {
      userID: Number(auth.userID),
      username: auth.username,
      access: { user: { library: true, write: true } },
    });
    return;
  }

  const auth = verifyApiKeyHeader(req);
  if (!auth) {
    sendJson(res, 403, { error: "Unauthorized" });
    return;
  }

  const collectionsMatch = /^\/users\/([^/]+)\/collections$/.exec(pathname);
  if (req.method === "GET" && collectionsMatch) {
    sendJson(res, 200, collections, { "Total-Results": String(collections.length) });
    return;
  }

  const itemsTopMatch =
    /^\/users\/([^/]+)\/collections\/([^/]+)\/items\/top$/.exec(pathname) ??
    /^\/users\/([^/]+)\/items\/top$/.exec(pathname);
  if (req.method === "GET" && itemsTopMatch) {
    const scopeCollectionKey = itemsTopMatch[2];
    const query = url.searchParams.get("q")?.trim().toLowerCase();
    const format = url.searchParams.get("format");

    const scopedItems = items.filter((item) => {
      if (item.data.deleted) return false;
      if (scopeCollectionKey && !item.data.collections.includes(scopeCollectionKey)) return false;
      if (query && !item.data.title.toLowerCase().includes(query)) return false;
      return true;
    });

    if (format === "versions") {
      const versions: Record<string, number> = {};
      for (const item of scopedItems) {
        versions[item.key] = item.version;
      }
      sendJson(res, 200, versions);
      return;
    }

    const start = Number(url.searchParams.get("start") ?? "0");
    const limit = Number(url.searchParams.get("limit") ?? "50");

    const fault = popMatchingFault(start);
    if (fault) {
      if (fault.delayMs && fault.delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, fault.delayMs));
      }
      if (fault.status === 429) {
        sendJson(
          res,
          429,
          { error: "Rate limited" },
          { "Retry-After": String(fault.retryAfter ?? 1) },
        );
        return;
      }
      if (fault.status && fault.status >= 400) {
        sendJson(res, fault.status, { error: "Injected error" });
        return;
      }
    }

    const sinceHeader = req.headers["if-modified-since-version"];
    if (sinceHeader !== undefined) {
      const since = Number(sinceHeader);
      if (Number.isFinite(since) && since >= collectionVersion) {
        res.writeHead(304, { "Last-Modified-Version": String(collectionVersion) });
        res.end();
        return;
      }
    }

    const page = scopedItems.slice(start, start + limit);
    sendJson(res, 200, page, { "Total-Results": String(scopedItems.length) });
    return;
  }

  if (req.method === "GET" && /^\/users\/[^/]+\/items\/trash$/.test(pathname)) {
    const trashed = items.filter((item) => Boolean(item.data.deleted));
    sendJson(res, 200, trashed, { "Total-Results": String(trashed.length) });
    return;
  }

  if (req.method === "GET" && /^\/users\/[^/]+\/deleted$/.test(pathname)) {
    sendJson(res, 200, { items: [] });
    return;
  }

  if (req.method === "POST" && /^\/users\/[^/]+\/items$/.test(pathname)) {
    const body = (await readJsonBody(req)) as Array<Record<string, unknown>>;
    const first = body[0] ?? {};
    createCounter += 1;
    const key = `ZOT00${String(createCounter).padStart(3, "0")}`;
    const version = collectionVersion + 1;
    collectionVersion = version;
    const created: MockZoteroItem = {
      key,
      version,
      links: {
        alternate: {
          href: `https://www.zotero.org/${VALID_USERNAME}/items/${key}`,
          type: "text/html",
        },
      },
      data: {
        key,
        version,
        itemType: String(first.itemType ?? "journalArticle"),
        title: String(first.title ?? "Untitled"),
        creators: Array.isArray(first.creators) ? (first.creators as MockZoteroCreator[]) : [],
        date: String(first.date ?? ""),
        publicationTitle: typeof first.publicationTitle === "string" ? first.publicationTitle : undefined,
        DOI: typeof first.DOI === "string" ? first.DOI : undefined,
        url: typeof first.url === "string" ? first.url : undefined,
        abstractNote: typeof first.abstractNote === "string" ? first.abstractNote : undefined,
        tags: Array.isArray(first.tags) ? (first.tags as MockZoteroTag[]) : [],
        collections: Array.isArray(first.collections) ? (first.collections as string[]) : [],
      },
    };
    items.push(created);
    sendJson(res, 200, { successful: { "0": created } });
    return;
  }

  const singleItemMatch = /^\/users\/[^/]+\/items\/([A-Za-z0-9]{8})$/.exec(pathname);
  if (singleItemMatch) {
    const itemKey = singleItemMatch[1]!;
    const item = items.find((entry) => entry.key === itemKey);
    if (!item) {
      sendJson(res, 404, { error: "Item not found" });
      return;
    }

    if (req.method === "GET") {
      sendJson(res, 200, item);
      return;
    }

    if (req.method === "PATCH") {
      const expectedHeader = req.headers["if-unmodified-since-version"];
      const expectedVersion = expectedHeader !== undefined ? Number(expectedHeader) : item.version;
      if (expectedVersion !== item.version) {
        res.writeHead(412, { "Last-Modified-Version": String(item.version) });
        res.end();
        return;
      }

      const patch = (await readJsonBody(req)) as Record<string, unknown>;
      const nextVersion = item.version + 1;
      item.version = nextVersion;
      item.data = {
        ...item.data,
        ...patch,
        key: item.key,
        version: nextVersion,
      };
      collectionVersion = Math.max(collectionVersion + 1, nextVersion);
      res.writeHead(204, { "Last-Modified-Version": String(nextVersion) });
      res.end();
      return;
    }
  }

  sendJson(res, 404, { error: `Unhandled route: ${req.method} ${pathname}` });
}

const server = createServer((req, res) => {
  void handleRequest(req, res).catch((err: unknown) => {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : "Mock server error" }));
  });
});

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`mock-zotero listening on http://127.0.0.1:${PORT}\n`);
});
