import type { AutomationWindow, RuleSenses, TokenOcclusionResult, TokenSight } from "@cogm/shared";
import type {
	MeasurementPolicy,
	RegionTriggerAction,
	RuleActionCommand,
	RuleMetadata,
	TurnTrackerView,
} from "@cogm/shared";
import type { z } from "zod";
import { AppError } from "@/platform/errors/app-error";
import type { RandomSource } from "@/platform/ports";

export const RULE_API_VERSION = 1;

export interface CharacterSheetPreview<T> {
	characterName: string;
	sheetData: T;
	errors: Array<{
		cell: string;
		message: string;
	}>;
	warnings?: Array<{
		cell: string;
		message: string;
	}>;
	patch?: unknown;
	providedFields?: string[];
	nameProvided?: boolean;
}

export interface CharacterSheetParseOptions {
	partial?: boolean;
}

export interface SessionStateContext {
	sessionId: string;
	characterId: string;
}

/** 规则专属的鉴定选项；未提供时为 undefined，由规则套用默认值 */
export type CheckInput = { options: unknown } | undefined;

export interface StateMutationResult<TSessionState> {
	state: TSessionState;
	/** 越阈提示（重伤线/濒死/单次 SAN 损失 ≥ 5 等），仅提示不自动挂状态 */
	hints: string[];
}

export interface PermanentFieldEditInput {
	field: string;
	value: number;
}

export interface RuntimeCharacter<TSheet, TState> {
	id: string;
	name: string;
	kind: "pc" | "npc";
	sheet: TSheet;
	state: TState;
}

/** 团内最近的检定类事件（check:resolved / check:amended），按 eventId 倒序 */
export interface RecentCheckEvent {
	eventId: number;
	type: string;
	payload: Record<string, unknown>;
}

export interface MapTargetSpatialRelation {
	/** 场景网格单位下的距离 */
	distance: number;
	/** 场景网格单位（如 ft / m） */
	units: string;
	/** 按阻挡墙计算的遮挡结果 */
	occlusion: TokenOcclusionResult;
}

export interface MapSpatialQuery {
	originCharacterId: string;
	targetCharacterIds: readonly string[];
	templateId?: string;
}

export interface MapSpatialResult {
	/**
	 * 仅当当前场景为地图且来源与目标各自拥有唯一可见绑定 token 且同楼层时，
	 * 才为该目标角色写入空间关系；否则省略该键以便规则回退旧流程。
	 */
	targets: Record<string, MapTargetSpatialRelation>;
	/** 当使用可见模板且来源拥有同楼层唯一可见绑定 token 时，返回来源到模板原点的空间关系 */
	templateOrigin?: MapTargetSpatialRelation;
}

export interface RuleRuntime<TSheet, TState> {
	sceneId?: string | null;
	automationLevel?: string;
	sceneActivationId?(): string | null;
	isGm: boolean;
	requested: boolean;
	resolvingRequestId?: string;
	hidden: boolean;
	random: RandomSource;
	ruleState: unknown;
	now?: number;
	newId?(): string;
	listCharacterIds?(): Promise<string[]>;
	mapTargets?(input: {
		templateId?: string;
		expected?: { shape: string; distance: number; width?: number; angle?: number; direction?: number };
	}): Promise<{ visible: string[]; covered: string[] } | null>;
	mapSpatial?(input: MapSpatialQuery): Promise<MapSpatialResult | null>;
	findCharacter(id: string): Promise<RuntimeCharacter<TSheet, TState> | null>;
	findContentEntry?(packId: string, entryId: string, type: string): Promise<unknown>;
	listPlayerCharacterIds?(): Promise<string[]>;
	nextId?(): string;
	/** 读取团内最近的检定事件，供规则动作（如修正已有检定）校验与定位目标 */
	recentCheckEvents(limit: number): Promise<RecentCheckEvent[]>;
}

export interface RuleMutation<TState> extends StateMutationResult<TState> {
	characterId: string;
	damageTaken?: number;
}

export interface RuleCheckResult<TState> extends Pick<RuleActionResult<TState>, "mutations" | "events" | "checkRequests" | "automationWindows"> {
	result: unknown;
	ruleState?: unknown;
}

/**
 * 规则动作产出的事件。通用层负责分配 eventId 与按「暗骰/NPC」统一裁定可见范围，
 * 规则只描述事件内容。
 */
export type RuleEmittedEvent =
	| {
			kind: "check";
			characterId: string;
			skillKey: string;
			result: unknown;
			hidden?: boolean;
			/** 设置时作为对该检定事件的修正（check:amended），否则为新结算（check:resolved） */
			amendsEventId?: number;
	  }
	| {
			kind: "rule";
			/** `rule:event` 的 kind，由规则自行定义 */
			ruleKind: string;
			characterId?: string;
			payload: unknown;
			hidden?: boolean;
	  };

export interface RuleActionResult<TState> {
	automationWindows?: AutomationWindow[];
	checkRequests?: { id: string; characterId: string; skillKey: string; options?: unknown; hidden?: boolean }[];
	mutations?: RuleMutation<TState>[];
	ruleState?: unknown;
	events?: RuleEmittedEvent[];
	/** 暗骰：判定事件与随之的状态变更仅发 GM，并追加 dice:sealed 封存提示 */
	hidden?: boolean;
	/** command:accepted 回执载荷，缺省为 `{ ok: true }` */
	replyPayload?: unknown;
}

/** 规则动作对通用层门控的声明（默认：仅进行中的团可用，玩家发起受发言阶段限制） */
export interface RuleActionPolicy {
	/** 团结束后仍可执行（如 CoC 7e 幸运恢复） */
	allowWhenEnded?: boolean;
	/** 玩家发起时不受阶段限制 */
	ignorePhase?: boolean;
}

export function unsupportedRuleAction(): never {
	throw new AppError(
		"RULE_ACTION_UNSUPPORTED",
		"This rule system does not support this action",
	);
}

export abstract class RuleSystem<TSheet, TSessionState> {
	readonly senses?: RuleSenses;
	resolveAutomationWindow?(
		window: AutomationWindow, accepted: boolean, runtime: RuleRuntime<TSheet, TSessionState>,
	): Promise<RuleActionResult<TSessionState>>;
	settleRuleMutations?(
		mutations: RuleMutation<TSessionState>[],
		runtime: RuleRuntime<TSheet, TSessionState>,
	): Promise<RuleActionResult<TSessionState>>;
	/** Sheet-derived defaults used when a new token has no configured sight. */
	defaultTokenSight?(sheet: TSheet, units: string): TokenSight | undefined;
	abstract readonly id: string;
	abstract readonly metadata: RuleMetadata;
	abstract readonly characterSheetSchema: z.ZodType<TSheet>;
	validateNewCharacter?(sheet: TSheet): Promise<TSheet>;
	validateCharacterUpdate?(previous: TSheet, submitted: TSheet): Promise<TSheet>;
	abstract readonly sessionStateSchema: z.ZodType<TSessionState>;
	/**
	 * 内容包条目的 schema（按条目 type 索引）；声明后该规则才接受内容包。
	 * 安装时逐条校验 `data`，任何一条失败整包拒绝。
	 */
	readonly contentEntrySchemas?: Readonly<Record<string, z.ZodType>>;
	/** 相对于条目 data 的点分路径，* 匹配一个现有键或数组下标。 */
	readonly contentTranslatablePaths?: Readonly<Record<string, readonly string[]>>;
	/**
	 * 地图测量策略（对角线计距、默认单位、模板覆盖判定）；未声明的规则在地图上使用中性的精确距离。
	 * 通用地图代码只调用该接口，不判断具体规则。
	 */
	readonly measurement?: MeasurementPolicy;

	abstract validateCheckOptions(
		character: RuntimeCharacter<TSheet, TSessionState>,
		skillKey: string,
		input: CheckInput,
		runtime: RuleRuntime<TSheet, TSessionState>,
	): Promise<unknown>;
	abstract resolveCheck(
		character: RuntimeCharacter<TSheet, TSessionState>,
		skillKey: string,
		input: CheckInput,
		runtime: RuleRuntime<TSheet, TSessionState>,
	): Promise<RuleCheckResult<TSessionState>>;
	applyRuleAction?(
		command: RuleActionCommand,
		runtime: RuleRuntime<TSheet, TSessionState>,
	): Promise<RuleActionResult<TSessionState>>;
	/** 声明规则动作的通用门控；未实现时按默认策略处理 */
	ruleActionPolicy?(command: RuleActionCommand): RuleActionPolicy;
	viewRuleState?(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	): unknown;
	/** 将区域行为映射为本规则支持的动作。 */
	regionAction?(
		action: Extract<RegionTriggerAction, { type: "ruleAction" | "damage" | "status" }>,
		characterId: string | undefined,
	): RuleActionCommand | undefined;
	/**
	 * 把规则运行态（`sessions.rule_state_json`）投影为通用回合视图。
	 * 对 GM 返回完整视图（含被隐藏的参战者，带 hidden 标记）；对其他人必须在服务端滤掉隐藏者。
	 * 无进行中的回合时返回 null。
	 */
	viewTurnTracker?(
		state: unknown,
		viewer: { isGm: boolean; characterIds: readonly string[] },
	): TurnTrackerView | null;
	reconcileRuleState?(
		state: unknown,
		isEnrolled: (characterId: string) => boolean,
	): unknown;
	abstract projectSyncState(state: TSessionState): Record<string, number>;

	/** 新建人物时的规则空卡 */
	abstract createEmptySheet(): TSheet;
	validateNewSheet?(sheet: TSheet, roll?: unknown): void;
	validateSheetUpdate?(before: TSheet, after: TSheet): void;
	applySheetAction?(sheet: TSheet, input: unknown, random: RandomSource): TSheet;

	parseCharacterSheet?(
		input: ArrayBuffer,
		options?: CharacterSheetParseOptions,
	): Promise<CharacterSheetPreview<TSheet>>;

	abstract initializeSessionState(
		sheet: TSheet,
		context?: SessionStateContext,
	): TSessionState;
	abstract recalculateStateOnSync(
		state: TSessionState,
		newSheet: TSheet,
	): TSessionState;
	abstract projectPublicSheet(sheet: TSheet): unknown;
	abstract mergeSheetPatch(base: TSheet, patch: unknown): TSheet;
	abstract readonly publicStateFields: readonly string[];
	abstract projectPublicSessionState(
		state: TSessionState,
		fields: readonly string[],
	): unknown;
	/** GM 状态编辑：规则负责合并、钳制与阈值提示（edit 为 GM 指令的原始 JSON） */
	abstract applyGmStateEdit(
		state: TSessionState,
		edit: Record<string, unknown>,
	): StateMutationResult<TSessionState>;

	abstract viewSessionState(
		state: TSessionState,
		viewer: { hidden: boolean },
	): TSessionState;

	/** 规则声明的终生字段当前取值，供 GM 修改审计比较 */
	abstract readPermanentFields(sheet: TSheet): Record<string, number>;

	/** GM 修改规则声明的终生字段；未知字段抛错 */
	abstract applyPermanentFieldEdit(
		sheet: TSheet,
		edit: PermanentFieldEditInput,
	): TSheet;

	/** 读取规则卡中记录的调查员伙伴角色 ID（可选，供同团双向关联展示） */
	readPartnerCharacterIds?(sheet: TSheet): string[];
}
