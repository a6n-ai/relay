CREATE TABLE `embed_session` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`key_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`app_id` text NOT NULL,
	`subject_id` text NOT NULL,
	`subject_name` text,
	`grants` text NOT NULL,
	`origin` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`key_id`) REFERENCES `apikey`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `embed_session_token_hash` ON `embed_session` (`token_hash`);--> statement-breakpoint
CREATE INDEX `embed_session_expires` ON `embed_session` (`expires_at`);--> statement-breakpoint
ALTER TABLE `app` ADD `embed_origins` text DEFAULT '[]' NOT NULL;