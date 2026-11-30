CREATE TABLE `access_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`actor_type` text NOT NULL,
	`token_prefix` text,
	`action` text NOT NULL,
	`target` text,
	`ip_hash` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "access_logs_actor_type" CHECK("access_logs"."actor_type" in ('web_session', 'api_token', 'anonymous')),
	CONSTRAINT "access_logs_action" CHECK("access_logs"."action" in ('login_success', 'login_failed', 'login_rate_limited', 'password_changed', 'token_created', 'token_revoked', 'token_rotated', 'session_locked', 'agent_mutation'))
);
--> statement-breakpoint
CREATE INDEX `access_logs_created_at_idx` ON `access_logs` (`created_at`);--> statement-breakpoint
CREATE TABLE `advising_action_items` (
	`id` text PRIMARY KEY NOT NULL,
	`advising_note_id` text,
	`research_id` text NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`due_date` text,
	`completed_at` integer,
	`created_via` text DEFAULT 'web' NOT NULL,
	`actor_label` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`advising_note_id`) REFERENCES `advising_notes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`research_id`) REFERENCES `researches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `advising_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`research_id` text NOT NULL,
	`paper_id` text,
	`session_date` text NOT NULL,
	`title` text NOT NULL,
	`advisor` text,
	`summary` text NOT NULL,
	`decisions` text,
	`created_via` text DEFAULT 'web' NOT NULL,
	`actor_label` text,
	`client_request_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`research_id`) REFERENCES `researches`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `advising_notes_client_request_id_unique` ON `advising_notes` (`client_request_id`);--> statement-breakpoint
CREATE TABLE `api_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`label` text NOT NULL,
	`token_prefix` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `api_tokens_token_hash_unique` ON `api_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `login_attempts` (
	`ip_hash` text PRIMARY KEY NOT NULL,
	`failed_count` integer DEFAULT 0 NOT NULL,
	`window_start_at` integer NOT NULL,
	`locked_until` integer
);
--> statement-breakpoint
CREATE TABLE `paper_references` (
	`id` text PRIMARY KEY NOT NULL,
	`paper_id` text NOT NULL,
	`reference_id` text NOT NULL,
	`in_sota_table` integer DEFAULT false NOT NULL,
	`sota_order` integer DEFAULT 0 NOT NULL,
	`sota_fields` text,
	`read_status` text DEFAULT 'unread' NOT NULL,
	`verification_status` text DEFAULT 'unverified' NOT NULL,
	`cited_in_sections` text DEFAULT '[]' NOT NULL,
	`relevance_notes` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`paper_id`) REFERENCES `papers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`reference_id`) REFERENCES `references`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `paper_references_pair_unique` ON `paper_references` (`paper_id`,`reference_id`);--> statement-breakpoint
CREATE TABLE `papers` (
	`id` text PRIMARY KEY NOT NULL,
	`research_id` text NOT NULL,
	`title` text NOT NULL,
	`type` text DEFAULT 'journal_article' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`abstract` text,
	`keywords` text,
	`doc_url` text,
	`zotero_collection_key` text,
	`zotero_collection_name` text,
	`sota_columns` text DEFAULT '[{"key":"method","label":"Method"},{"key":"dataset","label":"Dataset / Object"},{"key":"results","label":"Key Results"},{"key":"gap","label":"Gap / Limitation"},{"key":"derivation","label":"Positioning / Derivation"}]' NOT NULL,
	`proposed_row` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`research_id`) REFERENCES `researches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `references` (
	`id` text PRIMARY KEY NOT NULL,
	`zotero_key` text,
	`zotero_url` text,
	`zotero_version` integer,
	`zotero_collection_keys` text DEFAULT '[]' NOT NULL,
	`item_type` text DEFAULT 'journalArticle' NOT NULL,
	`title` text NOT NULL,
	`authors` text DEFAULT '[]' NOT NULL,
	`year` integer,
	`venue` text,
	`volume` text,
	`issue` text,
	`pages` text,
	`doi` text,
	`url` text,
	`abstract` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`local_pdf_path` text,
	`locally_modified_at` integer,
	`zotero_deleted` integer DEFAULT false NOT NULL,
	`last_synced_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `references_zotero_key_unique` ON `references` (`zotero_key`);--> statement-breakpoint
CREATE INDEX `references_doi_idx` ON `references` (`doi`);--> statement-breakpoint
CREATE TABLE `researches` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`abstract` text NOT NULL,
	`keywords` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`is_primary_focus` integer DEFAULT false NOT NULL,
	`source_doc_url` text,
	`workspace_path` text,
	`repo_path` text,
	`zotero_collection_key` text,
	`zotero_collection_name` text,
	`artifacts` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "researches_primary_focus_active" CHECK("researches"."is_primary_focus" = 0 OR "researches"."status" = 'active')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `researches_slug_unique` ON `researches` (`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `researches_primary_focus_unique` ON `researches` (`is_primary_focus`) WHERE "researches"."is_primary_focus" = 1;--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'owner' NOT NULL,
	`password_changed_at` integer,
	`session_version` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `zotero_connections` (
	`user_id` text PRIMARY KEY NOT NULL,
	`auth_method` text DEFAULT 'api_key' NOT NULL,
	`zotero_user_id` text NOT NULL,
	`zotero_username` text,
	`api_key` text NOT NULL,
	`key_last4` text NOT NULL,
	`last_verified_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `zotero_sync_state` (
	`user_id` text NOT NULL,
	`scope_key` text NOT NULL,
	`last_library_version` integer DEFAULT 0 NOT NULL,
	`last_synced_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `scope_key`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
