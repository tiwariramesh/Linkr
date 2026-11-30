-- Space types (2.1): Personal (private to its owner) or Shared (stored as 'team').
-- Existing spaces with other members or open invitations are Shared; the rest keep their kind.
UPDATE `spaces` SET `kind` = 'team'
WHERE `kind` = 'personal'
  AND ((SELECT count(*) FROM `space_members` WHERE `space_members`.`space_id` = `spaces`.`id`) > 1
    OR EXISTS (SELECT 1 FROM `space_invites` WHERE `space_invites`.`space_id` = `spaces`.`id`));
--> statement-breakpoint
-- An account may now have several Personal spaces; the one made at sign-up stays undeletable.
ALTER TABLE `spaces` ADD `is_primary` integer DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE `spaces` SET `is_primary` = 1
WHERE `id` IN (
  SELECT (SELECT `p`.`id` FROM `spaces` `p`
          WHERE `p`.`kind` = 'personal' AND `p`.`created_by` = `u`.`created_by`
          ORDER BY `p`.`created_at`, `p`.`rowid` LIMIT 1)
  FROM (SELECT DISTINCT `created_by` FROM `spaces` WHERE `created_by` IS NOT NULL) `u`
);
