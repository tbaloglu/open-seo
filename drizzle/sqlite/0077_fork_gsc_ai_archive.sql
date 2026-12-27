CREATE TABLE `gsc_ai_daily_page` (
	`project_id` text NOT NULL,
	`date` text NOT NULL,
	`page` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	PRIMARY KEY(`project_id`, `date`, `page`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gsc_ai_daily_page_page_idx` ON `gsc_ai_daily_page` (`project_id`,`page`,`date`);--> statement-breakpoint
CREATE TABLE `gsc_ai_daily_site` (
	`project_id` text NOT NULL,
	`date` text NOT NULL,
	`clicks` integer NOT NULL,
	`impressions` integer NOT NULL,
	PRIMARY KEY(`project_id`, `date`),
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
