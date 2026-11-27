-- 先把难度/奖惩骰（及极少数遗留的理智损失表达式）回填进 options_json，再删除这些规则专属列。
-- 仅回填 options_json 为空的请求（CoC 7e）；D&D 请求本就保存了 options_json，顶层列只是默认值。
UPDATE `check_requests` SET `options_json` = CASE
	WHEN `san_loss_expression` IS NULL THEN json_object('difficulty', `difficulty`, 'bonusDice', `bonus_dice`, 'penaltyDice', `penalty_dice`)
	ELSE json_object('difficulty', `difficulty`, 'bonusDice', `bonus_dice`, 'penaltyDice', `penalty_dice`, 'sanLossExpression', `san_loss_expression`)
END WHERE `options_json` IS NULL;--> statement-breakpoint
ALTER TABLE `check_requests` DROP COLUMN `difficulty`;--> statement-breakpoint
ALTER TABLE `check_requests` DROP COLUMN `bonus_dice`;--> statement-breakpoint
ALTER TABLE `check_requests` DROP COLUMN `penalty_dice`;--> statement-breakpoint
ALTER TABLE `check_requests` DROP COLUMN `san_loss_expression`;
