-- To-do (2.5), on top of the first To-do build's tables (0016): a task's checklist and repeat rule,
-- its estimate under the name the app uses, who made each list, and links and the source note
-- written as targets ("item:<id>", "folder:<id>") like links inside notes, instead of objects.
ALTER TABLE `task_lists` ADD `created_by` text REFERENCES `user`(`id`) ON DELETE set null;
--> statement-breakpoint
ALTER TABLE `tasks` RENAME COLUMN `duration_min` TO `estimate`;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `checklist` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `tasks` ADD `repeat` text;
--> statement-breakpoint
UPDATE `tasks` SET `links` = COALESCE(
	(SELECT json_group_array(json_extract(link.value, '$.kind') || ':' || json_extract(link.value, '$.id'))
		FROM json_each(`tasks`.`links`) AS link
		WHERE json_type(link.value) = 'object'),
	'[]')
WHERE json_valid(`links`) AND `links` <> '[]';
--> statement-breakpoint
UPDATE `tasks` SET `source` = CASE
	WHEN json_valid(`source`) AND json_type(`source`) = 'object'
		THEN json_extract(`source`, '$.kind') || ':' || json_extract(`source`, '$.id')
	ELSE NULL END
WHERE `source` IS NOT NULL;
--> statement-breakpoint
CREATE INDEX `tasks_list_idx` ON `tasks` (`list_id`);
--> statement-breakpoint
-- List colours were hex codes from a fixed palette; they become the app's colour names.
UPDATE `task_lists` SET `color` = CASE lower(`color`)
	WHEN '#2563eb' THEN 'blue'
	WHEN '#16a34a' THEN 'green'
	WHEN '#ea580c' THEN 'orange'
	WHEN '#7c3aed' THEN 'purple'
	WHEN '#db2777' THEN 'pink'
	WHEN '#0891b2' THEN 'teal'
	WHEN '#ca8a04' THEN 'amber'
	WHEN '#64748b' THEN 'gray'
	ELSE CASE WHEN `color` IN ('gray','red','orange','amber','green','teal','blue','indigo','purple','pink') THEN `color` ELSE NULL END
	END
WHERE `color` IS NOT NULL;
