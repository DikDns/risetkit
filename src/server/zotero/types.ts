export type ZoteroAuthor = {
  firstName?: string;
  lastName: string;
  creatorType?: string;
};

export type ZoteroCreator = {
  creatorType: string;
  firstName?: string;
  lastName?: string;
  name?: string;
};

export type ZoteroTag = {
  tag: string;
  type?: number;
};

export type ZoteroItemData = {
  key: string;
  version: number;
  itemType: string;
  title?: string;
  creators?: ZoteroCreator[];
  date?: string;
  DOI?: string;
  url?: string;
  abstractNote?: string;
  tags?: ZoteroTag[];
  collections?: string[];
  volume?: string;
  issue?: string;
  pages?: string;
  deleted?: boolean | number;
  publicationTitle?: string;
  proceedingsTitle?: string;
  conferenceName?: string;
  bookTitle?: string;
  publisher?: string;
  university?: string;
  institution?: string;
  repository?: string;
  websiteTitle?: string;
  blogTitle?: string;
  forumTitle?: string;
  encyclopediaTitle?: string;
  dictionaryTitle?: string;
  meetingName?: string;
  company?: string;
  [field: string]: unknown;
};

export type ZoteroItem = {
  key: string;
  version: number;
  links?: {
    alternate?: {
      href?: string;
      type?: string;
    };
  };
  data: ZoteroItemData;
};

export type ZoteroCollection = {
  key: string;
  version: number;
  data: {
    key: string;
    name: string;
    parentCollection: string | false;
    version?: number;
  };
  meta?: {
    numCollections?: number;
    numItems?: number;
  };
};

export type ZoteroKeyInfo = {
  zoteroUserId: string;
  zoteroUsername: string | null;
  hasLibrary: boolean;
  hasWrite: boolean;
};

export type ZoteroDeletedResponse = {
  collections?: string[];
  items?: string[];
  searches?: string[];
  tags?: string[];
  settings?: string[];
};

export type ZoteroFetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

export type ZoteroClientConfig = {
  baseUrl?: string;
  fetchFn?: ZoteroFetchFn;
  requestTimeoutMs?: number;
};

export type MappedZoteroReference = {
  zoteroKey: string;
  zoteroUrl: string | null;
  zoteroVersion: number;
  zoteroCollectionKeys: string[];
  itemType: string;
  title: string;
  authors: ZoteroAuthor[];
  year: number | null;
  venue: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  doi: string | null;
  url: string | null;
  abstract: string | null;
  tags: string[];
  zoteroDeleted: boolean;
};

export type LocalReferenceForPush = {
  id: string;
  zoteroKey: string | null;
  zoteroVersion: number | null;
  zoteroCollectionKeys: string[];
  itemType: string;
  title: string;
  authors: ZoteroAuthor[];
  year: number | null;
  venue: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  doi: string | null;
  url: string | null;
  abstract: string | null;
  tags: string[];
  locallyModifiedAt: Date | null;
};

export type ZoteroCollectionItemsResponse =
  | {
      status: "ok";
      items: ZoteroItem[];
      lastModifiedVersion: number;
      totalResults: number;
      backoffSeconds: number | null;
    }
  | { status: "not_modified"; lastModifiedVersion: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "timeout" };

export type ZoteroVersionsResponse =
  | { status: "ok"; versions: Record<string, number>; lastModifiedVersion: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "timeout" };

export type ZoteroDeletedItemsResponse =
  | { status: "ok"; deleted: ZoteroDeletedResponse; lastModifiedVersion: number }
  | { status: "rate_limited"; retryAfterSeconds: number }
  | { status: "timeout" };

export type ZoteroPatchResult =
  | { status: "ok"; zoteroVersion: number }
  | { status: "conflict_412"; remoteItem: ZoteroItem | null };

export type SyncCheckpoint = {
  nextScopeIndex: number;
  nextStart: number;
  processed: number;
};

export type SyncStatus = "completed" | "partial" | "timeout" | "rate_limited";

export type SyncCollectionResult = {
  status: SyncStatus;
  added: number;
  updated: number;
  linked: number;
  skippedLocallyModified: string[];
  markedDeleted: number;
  collectionVersion: number | null;
  retryAfterSeconds: number | null;
  checkpoint: SyncCheckpoint | null;
  scopesSynced: string[];
};
