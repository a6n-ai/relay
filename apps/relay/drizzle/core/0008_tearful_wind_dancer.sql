ALTER TABLE `workspace_profile` ADD `daily_message_quota` integer DEFAULT 500 NOT NULL;
--> statement-breakpoint
UPDATE `workspace_profile` SET `daily_message_quota` = 0;
