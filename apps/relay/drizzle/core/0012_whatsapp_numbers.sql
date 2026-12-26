CREATE TABLE `whatsapp_account` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`waba_id` text NOT NULL,
	`token_enc` text NOT NULL,
	`status` text DEFAULT 'connected' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_account_waba_id_unique` ON `whatsapp_account` (`waba_id`);--> statement-breakpoint
CREATE TABLE `whatsapp_number` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`workspace_id` text NOT NULL,
	`app_id` text NOT NULL,
	`phone_number_id` text NOT NULL,
	`phone` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `whatsapp_account`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_number_phone_number_id_unique` ON `whatsapp_number` (`phone_number_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_number_workspace` ON `whatsapp_number` (`workspace_id`);