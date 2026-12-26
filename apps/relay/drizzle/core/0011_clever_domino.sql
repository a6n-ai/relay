CREATE TABLE `storage_daily` (
	`workspace_id` text NOT NULL,
	`day` text NOT NULL,
	`bytes` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`workspace_id`, `day`)
);
