CREATE TABLE `number_grant` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`number_id` text NOT NULL,
	`member_id` text,
	`team_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspace`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`member_id`) REFERENCES `member`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`team_id`) REFERENCES `team`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "number_grant_one_target" CHECK(("number_grant"."member_id" IS NULL) <> ("number_grant"."team_id" IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `number_grant_member_unique` ON `number_grant` (`number_id`,`member_id`) WHERE "number_grant"."member_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `number_grant_team_unique` ON `number_grant` (`number_id`,`team_id`) WHERE "number_grant"."team_id" IS NOT NULL;