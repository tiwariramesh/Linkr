-- A dashboard per space: one shared grid of widgets. Widgets and their boxes are JSON.
CREATE TABLE `dashboards` (
	`space_id` text PRIMARY KEY NOT NULL,
	`widgets` text NOT NULL,
	`layout` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
