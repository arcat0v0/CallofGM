import { createChatCommandHandlers } from "@/modules/chat";
import { createGameplayCommandHandlers } from "@/modules/gameplay";
import { createHandoutCommandHandlers } from "@/modules/handouts";
import {
	createMapCommandHandlers,
	CreateSessionMapHandler,
	revealNotesOnHandoutGrant,
	triggerRegionsOnTurn,
	SwitchSceneHandler,
	UpdateSessionMapHandler,
} from "@/modules/maps";
import { createModerationCommandHandlers } from "@/modules/moderation";
import {
	type CommandHandler,
	createHistoryCommandHandlers,
	createHistoryRewindCommandHandlers,
} from "@/modules/realtime";
import {
	createStageCommandHandlers,
	DrizzleStageCommandRepository,
} from "@/modules/sessions";
import type { Container } from "./container";

/**
 * 全量实时命令处理器注册（composition root 的一部分）。
 * 生产入口与测试环境必须共用此函数，禁止各自拼装导致行为漂移。
 */
export function buildCommandHandlers(container: Container): CommandHandler[] {
	const gameplay = createGameplayCommandHandlers(container.ruleRegistry);
	const switchScene = new SwitchSceneHandler(container.mapsRepoFactory, container.ruleRegistry);
	const rule = gameplay.find((handler) => handler.type === "rule:action")!;
	const handouts = createHandoutCommandHandlers();
	const grantHandout = handouts.find((handler) => handler.type === "handout:grant")!;
	const regionCommands = { rule, switchScene, grantHandout, registry: container.ruleRegistry };
	return [
		...createChatCommandHandlers(),
		...gameplay.map((handler) => handler === rule ? triggerRegionsOnTurn(handler, container.mapsRepoFactory, regionCommands) : handler),
		...createStageCommandHandlers(
			container.ruleRegistry,
			(tx) => new DrizzleStageCommandRepository(tx),
			container.musicService,
		),
		switchScene,
		new CreateSessionMapHandler(container.mapsRepoFactory),
		new UpdateSessionMapHandler(container.mapsRepoFactory),
		...createMapCommandHandlers(container.mapsRepoFactory, container.ruleRegistry, regionCommands),
		// 发放情报后，关联该情报的地图笔记要对新受众出现
		...handouts.map((handler) =>
			revealNotesOnHandoutGrant(handler, container.mapsRepoFactory),
		),
		...createModerationCommandHandlers(),
		...createHistoryCommandHandlers(),
		...createHistoryRewindCommandHandlers(container.ruleRegistry),
	];
}
