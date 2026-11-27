-- PDF highlights: the page a passage starts on and the boxes that cover it (JSON, fractions of the
-- page). Both stay null for highlights on reader copies, so existing highlights are unchanged.
ALTER TABLE `highlights` ADD `page` integer;
--> statement-breakpoint
ALTER TABLE `highlights` ADD `rects` text;
--> statement-breakpoint

-- Text read out of an item once and kept: a PDF's text, or a YouTube video's transcript.
CREATE TABLE `item_texts` (
	`item_id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`ref` text NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	`text` text DEFAULT '' NOT NULL,
	`data` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint

-- Full-text search over that text, kept in step by triggers like the indexes in 0005.
CREATE VIRTUAL TABLE `texts_fts` USING fts5(body, tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3');
--> statement-breakpoint
CREATE TRIGGER `texts_fts_insert` AFTER INSERT ON `item_texts` BEGIN
  INSERT INTO texts_fts (rowid, body) VALUES (new.rowid, new.text);
END;
--> statement-breakpoint
CREATE TRIGGER `texts_fts_update` AFTER UPDATE OF text ON `item_texts` BEGIN
  UPDATE texts_fts SET body = new.text WHERE rowid = new.rowid;
END;
--> statement-breakpoint
CREATE TRIGGER `texts_fts_delete` AFTER DELETE ON `item_texts` BEGIN
  DELETE FROM texts_fts WHERE rowid = old.rowid;
END;
