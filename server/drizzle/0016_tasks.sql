-- To-do mode (2.0): task lists and tasks, per space. Tasks without a list are the space's to-do Inbox.
CREATE TABLE `task_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`title` text NOT NULL,
	`color` text,
	`position` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_lists_space_idx` ON `task_lists` (`space_id`);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`list_id` text,
	`title` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`priority` integer DEFAULT 4 NOT NULL,
	`due_date` text,
	`due_time` text,
	`duration_min` integer,
	`done_at` text,
	`position` text NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`source` text,
	`created_by` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`list_id`) REFERENCES `task_lists`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `tasks_space_idx` ON `tasks` (`space_id`);
--> statement-breakpoint
CREATE INDEX `tasks_due_idx` ON `tasks` (`space_id`,`due_date`);
