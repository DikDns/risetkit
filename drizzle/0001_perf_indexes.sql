CREATE INDEX `advising_action_items_research_id_idx` ON `advising_action_items` (`research_id`);--> statement-breakpoint
CREATE INDEX `advising_action_items_note_id_idx` ON `advising_action_items` (`advising_note_id`);--> statement-breakpoint
CREATE INDEX `advising_notes_research_id_idx` ON `advising_notes` (`research_id`);--> statement-breakpoint
CREATE INDEX `api_tokens_user_id_idx` ON `api_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `paper_references_reference_id_idx` ON `paper_references` (`reference_id`);--> statement-breakpoint
CREATE INDEX `papers_research_id_idx` ON `papers` (`research_id`);--> statement-breakpoint
CREATE INDEX `references_updated_at_idx` ON `references` (`updated_at`);