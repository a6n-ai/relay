UPDATE `organization_role` SET `permission` = replace(`permission`, '"list":', '"segment":');--> statement-breakpoint
UPDATE `apikey` SET `permissions` = replace(`permissions`, '"list":', '"segment":') WHERE `permissions` IS NOT NULL;--> statement-breakpoint
UPDATE `embed_session` SET `grants` = replace(`grants`, '"list":', '"segment":');
