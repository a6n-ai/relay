ALTER TABLE `workspace_profile` ADD `ses_tenants` text;--> statement-breakpoint
ALTER TABLE `workspace_profile` ADD `sending_paused` integer DEFAULT false NOT NULL;