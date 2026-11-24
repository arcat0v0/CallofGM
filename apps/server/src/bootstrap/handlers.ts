import { createChatCommandHandlers } from "@/modules/chat";
import { createGameplayCommandHandlers } from "@/modules/gameplay";
import { createHandoutCommandHandlers } from "@/modules/handouts";
import {
	createMapCommandHandlers,
	CreateSessionMapHandler,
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
	return [
		...createChatCommandHandlers(),
		...createGameplayCommandHandlers(container.ruleRegistry),
		...createStageCommandHandlers(
			container.ruleRegistry,
			(tx) => new DrizzleStageCommandRepository(tx),
		),
		new SwitchSceneHandler(container.mapsRepoFactory, container.ruleRegistry),
		new CreateSessionMapHandler(container.mapsRepoFactory),
		new UpdateSessionMapHandler(container.mapsRepoFactory),
		...createMapCommandHandlers(container.mapsRepoFactory, container.ruleRegistry),
		...createHandoutCommandHandlers(),
		...createModerationCommandHandlers(),
		...createHistoryCommandHandlers(),
		...createHistoryRewindCommandHandlers(container.ruleRegistry),
	];
}
