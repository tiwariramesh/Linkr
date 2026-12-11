-- 2.10: a reminder time on a task's day, and the person a task is given to (a member of its space).
ALTER TABLE `tasks` ADD `remind_time` text;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `assignee_id` text REFERENCES `user`(`id`) ON DELETE set null;
