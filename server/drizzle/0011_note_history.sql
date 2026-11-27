CREATE TABLE `note_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`space_id` text NOT NULL,
	`doc_kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`body` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`hash` text NOT NULL,
	`size` integer NOT NULL,
	`author_id` text,
	`started_at` text NOT NULL,
	`saved_at` text NOT NULL,
	`reason` text NOT NULL,
	`restored_from` integer,
	`sealed` integer DEFAULT false NOT NULL,
	`kept` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `note_versions_doc_idx` ON `note_versions` (`doc_kind`,`doc_id`,`id`);--> statement-breakpoint
CREATE INDEX `note_versions_space_idx` ON `note_versions` (`space_id`);--> statement-breakpoint
CREATE TABLE `note_block_attrs` (
	`space_id` text NOT NULL,
	`doc_kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`block_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	PRIMARY KEY(`doc_kind`, `doc_id`, `block_id`, `key`)
);
--> statement-breakpoint
CREATE INDEX `note_block_attrs_space_idx` ON `note_block_attrs` (`space_id`,`key`,`value`);--> statement-breakpoint
-- History begins with every note as it is now (sealed, so the first edit starts a new version; the
-- hash is filled in when first compared).
INSERT INTO `note_versions` (`space_id`, `doc_kind`, `doc_id`, `body`, `notes`, `hash`, `size`, `author_id`, `started_at`, `saved_at`, `reason`, `sealed`, `kept`)
	SELECT `space_id`, 'item', `id`, `body`, `notes`, '', length(`body`), NULL, `updated_at`, `updated_at`, 'earlier', 1, 1 FROM `items` WHERE `body` IS NOT NULL;--> statement-breakpoint
INSERT INTO `note_versions` (`space_id`, `doc_kind`, `doc_id`, `body`, `notes`, `hash`, `size`, `author_id`, `started_at`, `saved_at`, `reason`, `sealed`, `kept`)
	SELECT `space_id`, 'folder', `id`, `body`, `notes`, '', length(`body`), NULL, `updated_at`, `updated_at`, 'earlier', 1, 1 FROM `folders` WHERE `body` IS NOT NULL;
