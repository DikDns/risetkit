import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { DEFAULT_SOTA_COLUMNS, type SotaColumn } from "@/lib/sota/defaults";

const id = () => text("id").primaryKey().notNull().$defaultFn(() => crypto.randomUUID());
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });
const createdAt = () => timestamp("created_at").notNull().$defaultFn(() => new Date());
const updatedAt = () => timestamp("updated_at").notNull().$onUpdateFn(() => new Date());
const strings = (name: string) => text(name, { mode: "json" }).$type<string[]>();

export const researches = sqliteTable("researches", {
  id: id(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  abstract: text("abstract").notNull(),
  keywords: strings("keywords").notNull().default([]),
  status: text("status", { enum: ["active", "deferred", "completed", "archived"] }).notNull().default("active"),
  isPrimaryFocus: integer("is_primary_focus", { mode: "boolean" }).notNull().default(false),
  sourceDocUrl: text("source_doc_url"),
  workspacePath: text("workspace_path"),
  repoPath: text("repo_path"),
  zoteroCollectionKey: text("zotero_collection_key"),
  zoteroCollectionName: text("zotero_collection_name"),
  artifacts: text("artifacts"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("researches_primary_focus_unique").on(table.isPrimaryFocus).where(sql`${table.isPrimaryFocus} = 1`),
  check("researches_primary_focus_active", sql`${table.isPrimaryFocus} = 0 OR ${table.status} = 'active'`),
]);

export const papers = sqliteTable("papers", {
  id: id(),
  researchId: text("research_id").notNull().references(() => researches.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  type: text("type", { enum: ["thesis", "proposal", "journal_article", "conference_paper", "presentation", "other"] }).notNull().default("journal_article"),
  status: text("status", { enum: ["draft", "review", "submitted", "published", "archived"] }).notNull().default("draft"),
  abstract: text("abstract"),
  keywords: strings("keywords"),
  docUrl: text("doc_url"),
  zoteroCollectionKey: text("zotero_collection_key"),
  zoteroCollectionName: text("zotero_collection_name"),
  sotaColumns: text("sota_columns", { mode: "json" }).$type<SotaColumn[]>().notNull().default(DEFAULT_SOTA_COLUMNS),
  proposedRow: text("proposed_row"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index("papers_research_id_idx").on(table.researchId),
]);

type Author = { firstName?: string; lastName: string; creatorType?: string };

export const references = sqliteTable("references", {
  id: id(),
  zoteroKey: text("zotero_key").unique(),
  zoteroUrl: text("zotero_url"),
  zoteroVersion: integer("zotero_version"),
  zoteroCollectionKeys: strings("zotero_collection_keys").notNull().default([]),
  itemType: text("item_type").notNull().default("journalArticle"),
  title: text("title").notNull(),
  authors: text("authors", { mode: "json" }).$type<Author[]>().notNull().default([]),
  year: integer("year"),
  venue: text("venue"),
  volume: text("volume"),
  issue: text("issue"),
  pages: text("pages"),
  doi: text("doi"),
  url: text("url"),
  abstract: text("abstract"),
  tags: strings("tags").notNull().default([]),
  localPdfPath: text("local_pdf_path"),
  locallyModifiedAt: timestamp("locally_modified_at"),
  zoteroDeleted: integer("zotero_deleted", { mode: "boolean" }).notNull().default(false),
  lastSyncedAt: timestamp("last_synced_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index("references_doi_idx").on(table.doi),
  index("references_updated_at_idx").on(table.updatedAt),
]);

export const paperReferences = sqliteTable("paper_references", {
  id: id(),
  paperId: text("paper_id").notNull().references(() => papers.id, { onDelete: "cascade" }),
  referenceId: text("reference_id").notNull().references(() => references.id, { onDelete: "restrict" }),
  inSotaTable: integer("in_sota_table", { mode: "boolean" }).notNull().default(false),
  sotaOrder: integer("sota_order").notNull().default(0),
  sotaFields: text("sota_fields"),
  readStatus: text("read_status", { enum: ["unread", "reading", "read"] }).notNull().default("unread"),
  verificationStatus: text("verification_status", { enum: ["unverified", "verified"] }).notNull().default("unverified"),
  citedInSections: strings("cited_in_sections").notNull().default([]),
  relevanceNotes: text("relevance_notes").notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex("paper_references_pair_unique").on(table.paperId, table.referenceId),
  index("paper_references_reference_id_idx").on(table.referenceId),
]);

export const advisingNotes = sqliteTable("advising_notes", {
  id: id(),
  researchId: text("research_id").notNull().references(() => researches.id, { onDelete: "cascade" }),
  paperId: text("paper_id").references(() => papers.id, { onDelete: "set null" }),
  sessionDate: text("session_date").notNull(),
  title: text("title").notNull(),
  advisor: text("advisor"),
  summary: text("summary").notNull(),
  decisions: text("decisions"),
  createdVia: text("created_via", { enum: ["web", "api_token"] }).notNull().default("web"),
  actorLabel: text("actor_label"),
  clientRequestId: text("client_request_id").unique(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index("advising_notes_research_id_idx").on(table.researchId),
]);

export const advisingActionItems = sqliteTable("advising_action_items", {
  id: id(),
  advisingNoteId: text("advising_note_id").references(() => advisingNotes.id, { onDelete: "set null" }),
  researchId: text("research_id").notNull().references(() => researches.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  status: text("status", { enum: ["open", "in_progress", "done"] }).notNull().default("open"),
  dueDate: text("due_date"),
  completedAt: timestamp("completed_at"),
  createdVia: text("created_via", { enum: ["web", "api_token"] }).notNull().default("web"),
  actorLabel: text("actor_label"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index("advising_action_items_research_id_idx").on(table.researchId),
  index("advising_action_items_note_id_idx").on(table.advisingNoteId),
]);

export const users = sqliteTable("users", {
  id: id(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["owner", "user"] }).notNull().default("owner"),
  passwordChangedAt: timestamp("password_changed_at"),
  sessionVersion: integer("session_version").notNull().default(1),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const zoteroConnections = sqliteTable("zotero_connections", {
  userId: text("user_id").primaryKey().notNull().references(() => users.id, { onDelete: "cascade" }),
  authMethod: text("auth_method", { enum: ["api_key", "oauth"] }).notNull().default("api_key"),
  zoteroUserId: text("zotero_user_id").notNull(),
  zoteroUsername: text("zotero_username"),
  apiKey: text("api_key").notNull(),
  keyLast4: text("key_last4").notNull(),
  lastVerifiedAt: timestamp("last_verified_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const zoteroSyncState = sqliteTable("zotero_sync_state", {
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  scopeKey: text("scope_key").notNull(),
  lastLibraryVersion: integer("last_library_version").notNull().default(0),
  lastSyncedAt: timestamp("last_synced_at").notNull(),
}, (table) => [primaryKey({ columns: [table.userId, table.scopeKey] })]);

export const apiTokens = sqliteTable("api_tokens", {
  id: id(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  tokenPrefix: text("token_prefix").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: createdAt(),
}, (table) => [
  index("api_tokens_user_id_idx").on(table.userId),
]);

export const loginAttempts = sqliteTable("login_attempts", {
  ipHash: text("ip_hash").primaryKey().notNull(),
  failedCount: integer("failed_count").notNull().default(0),
  windowStartAt: timestamp("window_start_at").notNull(),
  lockedUntil: timestamp("locked_until"),
});

export const auditActors = ["web_session", "api_token", "anonymous"] as const;
export const auditActions = [
  "login_success", "login_failed", "login_rate_limited", "password_changed",
  "token_created", "token_revoked", "token_rotated", "session_locked", "agent_mutation",
] as const;

const sqlStringList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(", "));

export const accessLogs = sqliteTable("access_logs", {
  id: id(),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  actorType: text("actor_type", { enum: auditActors }).notNull(),
  tokenPrefix: text("token_prefix"),
  action: text("action", { enum: auditActions }).notNull(),
  target: text("target"),
  ipHash: text("ip_hash"),
  createdAt: createdAt(),
}, (table) => [
  index("access_logs_created_at_idx").on(table.createdAt),
  check("access_logs_actor_type", sql`${table.actorType} in (${sqlStringList(auditActors)})`),
  check("access_logs_action", sql`${table.action} in (${sqlStringList(auditActions)})`),
]);

export const appSettings = sqliteTable("app_settings", {
  key: text("key", { enum: ["idleTimeoutMinutes", "onboardingDismissed", "boundZoteroUserId"] }).primaryKey().notNull(),
  value: text("value", { mode: "json" }).notNull(),
  updatedAt: updatedAt(),
});
