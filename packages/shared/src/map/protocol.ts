import { z } from "zod";
import { MapConfig } from "./config";

const Coordinate = z.number().finite().min(-1_000_000).max(1_000_000);

/** 团内新建地图（不关联模组模板） */
export const CreateSessionMapCommand = z.object({
	name: z.string().trim().min(1).max(80),
	map: MapConfig.optional(),
	/** 创建后立即切换 */
	activate: z.boolean().default(true),
});
export type CreateSessionMapCommand = z.infer<typeof CreateSessionMapCommand>;

export const UpdateSessionMapCommand = z.object({
	sceneId: z.string().min(1),
	name: z.string().trim().min(1).max(80).optional(),
	map: MapConfig,
});
export type UpdateSessionMapCommand = z.infer<typeof UpdateSessionMapCommand>;

export const SceneMapUpdatedEvent = z.object({
	sceneId: z.string(),
	name: z.string(),
	map: MapConfig,
});
export type SceneMapUpdatedEvent = z.infer<typeof SceneMapUpdatedEvent>;

export const DoorToggleCommand = z.object({
	sceneId: z.string().min(1).max(64),
	wallId: z.string().min(1).max(64),
	action: z.enum(["toggle", "lock", "unlock"]).default("toggle"),
});
export type DoorToggleCommand = z.infer<typeof DoorToggleCommand>;

// ---------- 临时通道（不分配 eventId、不进日志、不补发） ----------

export const MAP_TEMP_MESSAGE_TYPES = [
	"map:cursor",
	"map:ping",
	"map:ruler",
	"map:drag-preview",
	"map:targets",
] as const;
export type MapTempMessageType = (typeof MAP_TEMP_MESSAGE_TYPES)[number];

export const MapCursorMessage = z.object({
	type: z.literal("map:cursor"),
	sceneId: z.string().min(1),
	/** null 表示光标离开地图 */
	position: z.object({ x: Coordinate, y: Coordinate }).nullable(),
});
export const MapPingMessage = z.object({
	type: z.literal("map:ping"),
	sceneId: z.string().min(1),
	position: z.object({ x: Coordinate, y: Coordinate }),
	/** 强调 ping（长按）；GM 可用 pull 把所有人视角拉到该处 */
	style: z.enum(["ping", "alert", "pull"]).default("ping"),
});
export const MapRulerMessage = z.object({
	type: z.literal("map:ruler"),
	sceneId: z.string().min(1),
	/** 空数组表示标尺已清除 */
	waypoints: z.array(z.object({ x: Coordinate, y: Coordinate })).max(64),
	/** 仅 GM 可见（GM 私下测量） */
	gmOnly: z.boolean().optional(),
});
/** 单次目标共享最多携带的棋子数 */
export const MAX_SHARED_TARGETS = 32;

export const MapDragPreviewMessage = z.object({
	type: z.literal("map:drag-preview"),
	sceneId: z.string().min(1),
	tokenId: z.string().min(1).max(64),
	/** null 表示拖动结束或取消 */
	position: z.object({ x: Coordinate, y: Coordinate }).nullable(),
	/** 拖动的是 GM 隐藏的 token：只发给 GM，避免经预览泄露其位置 */
	gmOnly: z.boolean().optional(),
});
export const MapTargetsMessage = z.object({
	type: z.literal("map:targets"),
	sceneId: z.string().min(1).max(64),
	/** 空数组表示主动关闭或清空共享目标；服务端按当前活动地图与非隐藏 token 权威过滤 */
	tokenIds: z.array(z.string().min(1).max(64)).max(MAX_SHARED_TARGETS),
});

export const MapTempClientMessage = z.discriminatedUnion("type", [
	MapCursorMessage,
	MapPingMessage,
	MapRulerMessage,
	MapDragPreviewMessage,
	MapTargetsMessage,
]);
export type MapTempClientMessage = z.infer<typeof MapTempClientMessage>;

/** 服务端转发：附带发送者信息，不回显给发送者 */
export const MapTempServerPayload = z.object({
	from: z.object({
		holderKey: z.string(),
		name: z.string(),
		isGm: z.boolean(),
		color: z.string(),
	}),
	message: MapTempClientMessage,
});
export type MapTempServerPayload = z.infer<typeof MapTempServerPayload>;

/**
 * 席位在地图上的稳定颜色（光标、ping 共用）。由席位 holderKey 散列得出，
 * 服务端写入转发载荷，客户端用同一函数给自己的 ping 上色，保证所有人看到同一种颜色。
 */
export function holderColor(holderKey: string): string {
	let hash = 0;
	for (const char of holderKey) {
		hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	}
	return `hsl(${hash % 360} 75% 62%)`;
}

/** 拖动预览最高频率 */
export const MAP_DRAG_PREVIEW_HZ = 15;
export const MAP_CURSOR_HZ = 10;
export const MAP_TARGETS_HZ = 5;

/** 仅 GM 可见，回滚后已归档记录不再占用一次性触发器。 */
export const RegionTriggeredEvent = z.object({
	key: z.string(),
	sceneId: z.string(),
	regionId: z.string(),
	tokenId: z.string(),
	event: z.enum(["enter", "leave", "turnStart", "turnEnd"]),
	action: z.enum(["ruleAction", "damage", "status", "teleport", "changeLevel", "switchScene", "showNote"]),
});
export type RegionTriggeredEvent = z.infer<typeof RegionTriggeredEvent>;

export const RegionSceneRequestedEvent = z.object({ sceneId: z.string(), name: z.string() });
export type RegionSceneRequestedEvent = z.infer<typeof RegionSceneRequestedEvent>;
