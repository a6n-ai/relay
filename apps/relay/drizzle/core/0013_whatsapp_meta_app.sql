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
ALTER TABLE `whatsapp_account` ADD `meta_app_ref` text REFERENCES whatsapp_meta_app(id);--> statement-breakpoint
ALTER TABLE `whatsapp_account` ADD `name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `whatsapp_account` ADD `token_expires_at` integer;