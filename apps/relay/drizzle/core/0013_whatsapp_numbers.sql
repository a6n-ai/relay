CREATE TABLE `whatsapp_account` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`waba_id` text NOT NULL,
	`token_enc` text NOT NULL,
	`meta_app_ref` text,
	`name` text DEFAULT '' NOT NULL,
	`token_expires_at` integer,
	`status` text DEFAULT 'connected' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`meta_app_ref`) REFERENCES `whatsapp_meta_app`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_account_waba_id_unique` ON `whatsapp_account` (`waba_id`);--> statement-breakpoint
CREATE TABLE `whatsapp_meta_app` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`meta_app_id` text NOT NULL,
	`secret_enc` text NOT NULL,
	`verify_token` text NOT NULL,
	`verified_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_meta_app_meta_app_id_unique` ON `whatsapp_meta_app` (`meta_app_id`);--> statement-breakpoint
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