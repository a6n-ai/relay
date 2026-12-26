CREATE TABLE `dead_letter` (
	`id` text PRIMARY KEY NOT NULL,
	`queue_message_id` text NOT NULL,
	`queue` text NOT NULL,
	`workspace_id` text,
	`reference` text,
	`body` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `dead_letter_queue_message_id_unique` ON `dead_letter` (`queue_message_id`);