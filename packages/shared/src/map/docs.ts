import { MapDocumentLevelId } from "./config";
import { TOKEN_MOVEMENT_MODES } from "./types";
import { z } from "zod";

const Coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const AssetId = z.string().min(1).max(64);
const Degrees = z.number().finite().min(-3600).max(3600);
const UnitInterval = z.number().min(0).max(1);
const SceneDistance = z.number().finite().nonnegative().max(100_000);
const SourceAngle = z.number().min(1).max(360);
const ShapeSize = Coordinate.positive(); // 地图像素

export const SCENE_DOC_COLLECTIONS = [
	"tokens",
	"tiles",
	"drawings",
	"templates",
	"notes",
	"fogReveals",
	"walls",
	"lights",
	"regions",
	"ambientSounds",
] as const;
export const SceneDocCollection = z.enum(SCENE_DOC_COLLECTIONS);
export type SceneDocCollection = z.infer<typeof SceneDocCollection>;

/** 单次命令最多处理的文档数 */
export const MAX_SCENE_DOCS_PER_COMMAND = 200;

/** FVTT 六档显示级别 */
export const TokenDisplayMode = z.enum([
	"none",
	"control",
	"owner-hover",
	"hover",
	"owner",
	"always",
]);
export type TokenDisplayMode = z.infer<typeof TokenDisplayMode>;

export const TokenDisposition = z.enum([
	"friendly",
	"neutral",
	"hostile",
	"secret",
]);
export type TokenDisposition = z.infer<typeof TokenDisposition>;

export const TokenMovementModeSchema = z.enum(TOKEN_MOVEMENT_MODES);

// ---------- 各集合的数据字段（不含 id / sort / hidden / createdBy） ----------

export const TokenSight = z.object({
	enabled: z.boolean().default(false),
	range: SceneDistance.default(0),
	angle: SourceAngle.default(360),
	visionMode: z.string().min(1).max(64).default("basic"),
	brightness: z.number().min(-1).max(1).default(0),
	saturation: z.number().min(-1).max(1).default(0),
	contrast: z.number().min(-1).max(1).default(0),
});
export type TokenSight = z.infer<typeof TokenSight>;

export const TokenDetectionMode = z.object({
	id: z.string().min(1).max(64),
	range: SceneDistance.default(0),
	enabled: z.boolean().default(true),
});
export type TokenDetectionMode = z.infer<typeof TokenDetectionMode>;

export const SourceDarknessRange = z.object({
	min: UnitInterval.default(0),
	max: UnitInterval.default(1),
}).refine(({ min, max }) => min <= max, { message: "min must be <= max" });
export type SourceDarknessRange = z.infer<typeof SourceDarknessRange>;

export const TokenLight = z.object({
	angle: SourceAngle.default(360),
	/** 亮光、昏暗光各自的半径（场景距离） */
	bright: SceneDistance.default(0),
	dim: SceneDistance.default(0),
	color: HexColor.nullable().default(null),
	alpha: UnitInterval.default(0.5),
	/** 负值代表黑暗源 */
	luminosity: z.number().min(-1).max(1).default(0.5),
	animation: z.object({
		type: z.string().min(1).max(64).default("none"),
		speed: z.number().min(0).max(10).default(5),
		intensity: z.number().min(0).max(10).default(5),
	}).prefault({}),
	darkness: SourceDarknessRange.prefault({}),
	walls: z.boolean().default(true),
});
export type TokenLight = z.infer<typeof TokenLight>;

export const LightData = TokenLight.extend({
	levelId: MapDocumentLevelId,
	x: Coordinate,
	y: Coordinate,
	rotation: Degrees.default(0),
});
export type LightData = z.infer<typeof LightData>;

export const TokenData = z.object({
	levelId: MapDocumentLevelId,
	/** 左上角像素坐标 */
	x: Coordinate,
	y: Coordinate,
	/** 占格数 */
	width: z.number().min(0.25).max(20).default(1),
	height: z.number().min(0.25).max(20).default(1),
	rotation: Degrees.default(0),
	elevation: z.number().finite().min(-10_000).max(10_000).default(0),
	movementMode: TokenMovementModeSchema.default("walk"),
	img: AssetId.nullable().default(null),
	name: z.string().trim().max(80).default(""),
	displayName: TokenDisplayMode.default("owner-hover"),
	displayBars: TokenDisplayMode.default("owner-hover"),
	disposition: TokenDisposition.default("neutral"),
	/** 关联的团内人物；linked=false 的怪物/NPC token 指向 token 专属实例 */
	characterId: z.string().min(1).max(64).nullable().default(null),
	linked: z.boolean().default(false),
	ownerUserIds: z.array(z.string().max(64)).max(32).default([]),
	/** 要显示在 token 上的规则状态条键（由规则的 tokenBars 提供） */
	bars: z.array(z.string().max(32)).max(3).default([]),
	/** 手动状态图标 id（规则 statusEffects 提供的标识） */
	statusIds: z.array(z.string().max(48)).max(24).default([]),
	locked: z.boolean().default(false),
	illusory: z.boolean().optional(),
	sight: TokenSight.prefault({}),
	detectionModes: z.array(TokenDetectionMode).max(32).default([]),
	light: TokenLight.prefault({}),
});
export type TokenData = z.infer<typeof TokenData>;

/** 人物卡上的原型 token：放置怪物/NPC 时作为 token 的默认值 */
export const PrototypeToken = z.object({
	img: AssetId.nullable().default(null),
	width: z.number().min(0.25).max(20).default(1),
	height: z.number().min(0.25).max(20).default(1),
	displayName: TokenDisplayMode.default("owner-hover"),
	displayBars: TokenDisplayMode.default("owner-hover"),
	disposition: TokenDisposition.default("neutral"),
	movementMode: TokenMovementModeSchema.default("walk"),
	bars: z.array(z.string().max(32)).max(3).default([]),
	light: TokenLight.prefault({}),
	sight: TokenSight.prefault({}),
	detectionModes: z.array(TokenDetectionMode).max(32).default([]),
});
export type PrototypeToken = z.infer<typeof PrototypeToken>;

export const TILE_LAYERS = ["below", "overhead"] as const;
export const TileData = z.object({
	levelId: MapDocumentLevelId,
	x: Coordinate,
	y: Coordinate,
	width: z.number().finite().min(1).max(100_000),
	height: z.number().finite().min(1).max(100_000),
	rotation: Degrees.default(0),
	img: AssetId,
	z: z.number().int().min(-1000).max(1000).default(0),
	layer: z.enum(TILE_LAYERS).default("below"),
	/** 屋顶：玩家拥有的 token 进入范围时淡出 */
	roof: z.boolean().default(false),
	occlusionAlpha: z.number().min(0).max(1).default(0.2),
	alpha: z.number().min(0).max(1).default(1),
});
export type TileData = z.infer<typeof TileData>;

export const DRAWING_TYPES = [
	"freehand",
	"rect",
	"ellipse",
	"polygon",
	"text",
] as const;
export const DrawingData = z.object({
	levelId: MapDocumentLevelId,
	type: z.enum(DRAWING_TYPES),
	/** 绝对坐标扁平数组：rect/ellipse 为 [x1,y1,x2,y2]，freehand/polygon 为顶点序列，text 为 [x,y] */
	points: z.array(Coordinate).min(2).max(4000),
	stroke: z
		.object({
			color: HexColor.default("#ffffff"),
			width: z.number().finite().min(0).max(100).default(4),
			alpha: z.number().min(0).max(1).default(1),
		})
		.default({ color: "#ffffff", width: 4, alpha: 1 }),
	fill: z
		.object({ color: HexColor, alpha: z.number().min(0).max(1).default(0.25) })
		.nullable()
		.default(null),
	text: z.string().max(500).optional(),
	fontSize: z.number().finite().min(8).max(400).default(48),
});
export type DrawingData = z.infer<typeof DrawingData>;

export const TemplateData = z.object({
	levelId: MapDocumentLevelId,
	shape: z.enum(["circle", "cone", "ray", "rect"]),
	x: Coordinate,
	y: Coordinate,
	/** 场景距离 */
	distance: z.number().finite().positive().max(100_000),
	angle: z.number().finite().min(1).max(360).default(90),
	direction: Degrees.default(0),
	width: z.number().finite().positive().max(10_000).default(1),
	color: HexColor.default("#ff6b35"),
	originTokenId: z.string().max(64).nullable().default(null),
});
export type TemplateData = z.infer<typeof TemplateData>;

export const NOTE_ICONS = [
	"pin",
	"book",
	"skull",
	"key",
	"star",
	"flag",
	"question",
	"door",
] as const;
export const NoteData = z.object({
	levelId: MapDocumentLevelId,
	x: Coordinate,
	y: Coordinate,
	icon: z.enum(NOTE_ICONS).default("pin"),
	label: z.string().trim().max(80).default(""),
	text: z.string().max(2000).default(""),
	handoutId: z.string().max(64).nullable().default(null),
});
export type NoteData = z.infer<typeof NoteData>;

export const FogRevealData = z.object({
	levelId: MapDocumentLevelId,
	mode: z.enum(["reveal", "hide"]),
	/** 绝对坐标扁平多边形顶点 */
	polygon: z.array(Coordinate).min(6).max(2000),
});
export type FogRevealData = z.infer<typeof FogRevealData>;

export const WallSenseRestriction = z.enum(["none", "limited", "normal", "proximity"]);
export type WallSenseRestriction = z.infer<typeof WallSenseRestriction>;
export const WallDoorState = z.enum(["closed", "open", "locked"]);
export type WallDoorState = z.infer<typeof WallDoorState>;

export const WallData = z.object({
	levelId: MapDocumentLevelId,
	c: z.tuple([Coordinate, Coordinate, Coordinate, Coordinate]),
	move: z.enum(["none", "normal"]).default("normal"),
	sight: WallSenseRestriction.default("normal"),
	light: WallSenseRestriction.default("normal"),
	sound: WallSenseRestriction.default("normal"),
	direction: z.enum(["both", "left", "right"]).default("both"),
	door: z.enum(["none", "door", "secret"]).default("none"),
	ds: WallDoorState.default("closed"),
	/** proximity 的阈值（场景距离），传给几何模块前转换为地图像素 */
	threshold: z.number().finite().nonnegative().default(0),
});
export type WallData = z.infer<typeof WallData>;

export const RegionShape = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("rect"),
		x: Coordinate,
		y: Coordinate,
		width: ShapeSize,
		height: ShapeSize,
	}),
	z.object({
		type: z.literal("ellipse"),
		x: Coordinate,
		y: Coordinate,
		radiusX: ShapeSize,
		radiusY: ShapeSize,
	}),
	z.object({
		type: z.literal("polygon"),
		points: z.array(z.object({ x: Coordinate, y: Coordinate })).min(3).max(1000).readonly(),
	}),
]);
export type RegionShape = z.infer<typeof RegionShape>;

export const RegionTriggerEvent = z.enum(["enter", "leave", "turnStart", "turnEnd"]);
export type RegionTriggerEvent = z.infer<typeof RegionTriggerEvent>;

export const RegionTriggerAction = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("ruleAction"),
		actionId: AssetId,
		params: z.record(z.string(), z.json()).default({}),
	}),
	z.object({
		type: z.literal("damage"),
		amount: z.number().finite().nonnegative(),
		damageType: AssetId.optional(),
	}),
	z.object({
		type: z.literal("status"),
		statusId: AssetId,
		operation: z.enum(["add", "remove"]).default("add"),
	}),
	z.object({ type: z.literal("teleport"), levelId: MapDocumentLevelId, x: Coordinate.optional(), y: Coordinate.optional(), regionId: AssetId.optional() })
		.refine(({ x, y, regionId }) => regionId ? x === undefined && y === undefined : x !== undefined && y !== undefined),

	z.object({ type: z.literal("changeLevel"), levelId: MapDocumentLevelId.default(null) }),
	z.object({ type: z.literal("switchScene"), sceneId: AssetId, confirm: z.boolean().default(true) }),
	z.object({ type: z.literal("showNote"), noteId: AssetId }),
]);
export type RegionTriggerAction = z.infer<typeof RegionTriggerAction>;

const TerrainMultiplier = z.number().finite().min(1).max(100);
export const DifficultTerrainModeMultipliers = z.object({
	walk: TerrainMultiplier.optional(),
	fly: TerrainMultiplier.optional(),
});
export type DifficultTerrainModeMultipliers = z.infer<typeof DifficultTerrainModeMultipliers>;

export const RegionBehavior = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("difficultTerrain"),
		multiplier: TerrainMultiplier,
		modeMultipliers: DifficultTerrainModeMultipliers.optional(),
	}),
	z.object({
		type: z.literal("trigger"),
		events: z.array(RegionTriggerEvent).min(1).max(4),
		action: RegionTriggerAction,
		once: z.boolean().default(false),
		playersOnly: z.boolean().default(false),
	}),
	z.object({ type: z.literal("suppressWeather") }),
	z.object({ type: z.literal("changeLevel"), levelId: MapDocumentLevelId.default(null) }),
]);
export type RegionBehavior = z.infer<typeof RegionBehavior>;

export const RegionData = z.object({
	levelId: MapDocumentLevelId,
	shapes: z.array(RegionShape).min(1).max(100),
	elevation: z.object({
		min: Coordinate.nullable().default(null),
		max: Coordinate.nullable().default(null),
	}).refine(({ min, max }) => min === null || max === null || min <= max, {
		message: "min must be <= max",
	}).prefault({}),
	behaviors: z.array(RegionBehavior).max(100).default([]),
});
export type RegionData = z.infer<typeof RegionData>;

export const AmbientSoundData = z.object({
	levelId: MapDocumentLevelId,
	x: Coordinate,
	y: Coordinate,
	radius: SceneDistance,
	assetId: AssetId,
	volume: UnitInterval.default(0.5),
	easing: z.boolean().default(true),
	walls: z.boolean().default(true),
	darkness: SourceDarknessRange.prefault({}),
});
export type AmbientSoundData = z.infer<typeof AmbientSoundData>;

export const SCENE_DOC_DATA = {
	tokens: TokenData,
	tiles: TileData,
	drawings: DrawingData,
	templates: TemplateData,
	notes: NoteData,
	fogReveals: FogRevealData,
	walls: WallData,
	lights: LightData,
	regions: RegionData,
	ambientSounds: AmbientSoundData,
} as const satisfies Record<SceneDocCollection, z.ZodType>;

export type SceneDocDataMap = {
	[C in SceneDocCollection]: z.infer<(typeof SCENE_DOC_DATA)[C]>;
};

export const SceneDocEnvelope = z.object({
	levelId: MapDocumentLevelId,
	id: z.string().min(1).max(64),
	sort: z.number().int().default(0),
	hidden: z.boolean().default(false),
	createdBy: z.string().nullable().default(null),
});

export const WallDoc = SceneDocEnvelope.extend(WallData.shape);
export type WallDoc = z.infer<typeof WallDoc>;
export const LightDoc = SceneDocEnvelope.extend(LightData.shape);
export type LightDoc = z.infer<typeof LightDoc>;
export const RegionDoc = SceneDocEnvelope.extend(RegionData.shape);
export type RegionDoc = z.infer<typeof RegionDoc>;
export const AmbientSoundDoc = SceneDocEnvelope.extend(AmbientSoundData.shape);
export type AmbientSoundDoc = z.infer<typeof AmbientSoundDoc>;

/** 传输与客户端使用的完整文档（信封字段与数据字段平铺） */
export type SceneDoc<C extends SceneDocCollection = SceneDocCollection> = {
	id: string;
	sort: number;
	hidden: boolean;
	createdBy: string | null;
} & SceneDocDataMap[C];

export const SceneDocLoose = z
	.object({
		levelId: MapDocumentLevelId,
		id: z.string().min(1).max(64),
		sort: z.number().int(),
		hidden: z.boolean(),
		createdBy: z.string().nullable(),
	})
	.passthrough();

export const SceneDocsSnapshot = z.object({
	sceneId: z.string(),
	docs: z.object({
		tokens: z.array(SceneDocLoose),
		tiles: z.array(SceneDocLoose),
		drawings: z.array(SceneDocLoose),
		templates: z.array(SceneDocLoose),
		notes: z.array(SceneDocLoose),
		fogReveals: z.array(SceneDocLoose),
		walls: z.array(SceneDocLoose).default([]),
		lights: z.array(SceneDocLoose).default([]),
		regions: z.array(SceneDocLoose).default([]),
		ambientSounds: z.array(SceneDocLoose).default([]),
	}),
});
export type SceneDocsSnapshot = z.infer<typeof SceneDocsSnapshot>;

export function emptySceneDocs(): Record<SceneDocCollection, never[]> {
	return {
		tokens: [],
		tiles: [],
		drawings: [],
		templates: [],
		notes: [],
		fogReveals: [],
		walls: [],
		lights: [],
		regions: [],
		ambientSounds: [],
	};
}

// ---------- 命令（payload） ----------

const DocList = z.array(z.record(z.string(), z.unknown())).min(1).max(MAX_SCENE_DOCS_PER_COMMAND);

export const SceneDocCreateCommand = z.object({
	sceneId: z.string().min(1),
	collection: SceneDocCollection,
	docs: DocList,
});
export const SceneDocUpdateCommand = SceneDocCreateCommand;
export const SceneDocDeleteCommand = SceneDocCreateCommand;
export type SceneDocCommand = z.infer<typeof SceneDocCreateCommand>;

/** 生成 token 时由服务端为 GM 创建怪物/NPC 实例 */
export const TokenSpawn = z.object({
	/** 作为原型的 NPC 人物（同规则、GM 自己的库角色） */
	characterId: z.string().min(1).max(64),
});
export type TokenSpawn = z.infer<typeof TokenSpawn>;

/** 棋子多段移动路径最多点数（含真实起点、中间路点与终点，与标尺上限对齐） */
export const MAX_TOKEN_MOVE_PATH_POINTS = 64;
/** 棋子更新命令中允许提交的中间路点上限（不含起点与终点） */
export const MAX_TOKEN_MOVE_WAYPOINTS = MAX_TOKEN_MOVE_PATH_POINTS - 2;

/**
 * 棋子多段移动命令附带的临时中间路点（棋子左上角场景坐标，不含起点与终点）。
 * 仅在 `scene-doc:update` 的 token 补丁中由服务端校验并用于碰撞与区域判定，严禁持久化到文档。
 */
export const TokenMovePath = z
	.array(z.object({ x: Coordinate, y: Coordinate }))
	.max(MAX_TOKEN_MOVE_WAYPOINTS);
export type TokenMovePath = z.infer<typeof TokenMovePath>;

// ---------- 事件 ----------

export const SceneDocsChangedEvent = z.object({
	sceneId: z.string(),
	collection: SceneDocCollection,
	docs: z.array(z.record(z.string(), z.unknown())),
});
export type SceneDocsChangedEvent = z.infer<typeof SceneDocsChangedEvent>;

export const SceneDocsDeletedEvent = z.object({
	sceneId: z.string(),
	collection: SceneDocCollection,
	ids: z.array(z.string()),
});
export type SceneDocsDeletedEvent = z.infer<typeof SceneDocsDeletedEvent>;
