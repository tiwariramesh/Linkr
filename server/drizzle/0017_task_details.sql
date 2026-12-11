-- To-do (2.5): a task's checklist, how it repeats, what it links to in Notes, and the note it was made in.
ALTER TABLE `tasks` ADD `checklist` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `repeat` text;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `links` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `source` text;
