-- 2.9: what a space shows: both modes, To-do only, or Notes only (Settings > Spaces and members).
ALTER TABLE `spaces` ADD `shows` text DEFAULT 'both' NOT NULL;
