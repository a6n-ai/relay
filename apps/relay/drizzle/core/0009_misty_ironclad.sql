CREATE TABLE `access_request` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`company` text NOT NULL,
	`country` text NOT NULL,
	`use_case` text NOT NULL,
	`ip_hash` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`decided_by` text,
	`decided_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "access_request_email_lower" CHECK("access_request"."email" = lower(trim("access_request"."email")))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `access_request_email_unique` ON `access_request` (`email`);