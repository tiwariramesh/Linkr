CREATE TABLE `bookmarks` (
	`id` text PRIMARY KEY NOT NULL,
	`space_id` text NOT NULL,
	`doc_kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`block_id` text NOT NULL,
	`label` text NOT NULL,
	`created_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`space_id`) REFERENCES `spaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bookmarks_block_idx` ON `bookmarks` (`doc_kind`,`doc_id`,`block_id`);--> statement-breakpoint
CREATE INDEX `bookmarks_space_idx` ON `bookmarks` (`space_id`);--> statement-breakpoint
CREATE TABLE `note_blocks` (
	`space_id` text NOT NULL,
	`doc_kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`block_id` text NOT NULL,
	`type` text NOT NULL,
	`level` integer,
	`text` text NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`doc_kind`, `doc_id`, `block_id`)
);
--> statement-breakpoint
CREATE INDEX `note_blocks_space_idx` ON `note_blocks` (`space_id`);--> statement-breakpoint
CREATE TABLE `note_docs` (
	`doc_kind` text NOT NULL,
	`doc_id` text NOT NULL,
	`space_id` text NOT NULL,
	`hash` text NOT NULL,
	PRIMARY KEY(`doc_kind`, `doc_id`)
);
--> statement-breakpoint
CREATE TABLE `note_links` (
	`space_id` text NOT NULL,
	`from_kind` text NOT NULL,
	`from_id` text NOT NULL,
	`from_block` text NOT NULL,
	`to_kind` text NOT NULL,
	`to_id` text NOT NULL,
	`to_block` text,
	`via` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `note_links_to_idx` ON `note_links` (`to_kind`,`to_id`);--> statement-breakpoint
CREATE INDEX `note_links_from_idx` ON `note_links` (`from_kind`,`from_id`);