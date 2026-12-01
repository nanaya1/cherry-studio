ALTER TABLE `agent_session` ADD `feature_kind` text DEFAULT 'general' NOT NULL;
--> statement-breakpoint
UPDATE `agent_session`
SET `feature_kind` = 'industrial-video'
WHERE `type` = 'conversation'
  AND `task_id` IS NULL
  AND `agent_id` IN (
    SELECT `id` FROM `agent`
    WHERE json_extract(`configuration`, '$.internal_kind') = 'industrial-video'
  );
