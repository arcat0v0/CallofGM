import type { RuleSenses } from "@cogm/shared";
import type {
	CharacterCreationRollDto,
	CharacterHistoryResponse,
	CharacterSheetContextResponse,
	CheckRequestDto,
	ContentEntryDto,
	MeasurementPolicy,
	RuleMetadata,
	SnapshotCharacter,
	TurnTrackerView,
} from "@cogm/shared";
import type { LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import type { ChatCheckView } from "@/features/chat/types";
import type { DiceAnimationRequest } from "@/features/dice-animation/model";

/** 提交链接上设定了车卡属性生成方式时，由车卡页传给规则编辑器的服务端掷骰上下文 */
export type RuleCreationRollContext = {
	options: unknown;
	roll: CharacterCreationRollDto | null;
	pending: boolean;
	/** 发起唯一一次掷骰（服务端生成） */
	onRoll: () => Promise<CharacterCreationRollDto | null>;
	/** 选定一套结果，选定后不可更改 */
	onChoose: (index: number) => Promise<CharacterCreationRollDto | null>;
};

export type RuleCreationOptionsEditorProps = {
	value: unknown | null;
	onChange: (value: unknown | null) => void;
	disabled?: boolean;
};

export type RuleCreationReviewProps = {
	roll: CharacterCreationRollDto;
	submittedSheet: unknown | null;
};

export type RuleCreationEditorProps = {
	guidedCreation?: boolean;
	onDraftInteraction?: () => void;
	onSheetAction?: (input: unknown) => Promise<void>;
	creation?: RuleCreationRollContext | null;
	sheet: unknown;
	onChange: (sheet: unknown) => void;
	showValidation: boolean;
	onValidityChange: (valid: boolean) => void;
	onWarningsChange?: (count: number) => void;
	characterName?: string;
	onCharacterNameChange?: (name: string) => void;
	background?: string;
	onBackgroundChange?: (background: string) => void;
	backgroundRequired?: boolean;
	portraitPreviewUrl?: string | null;
	portraitPending?: boolean;
	onPickPortraitFile?: (file: File) => void;
	onClearPendingPortrait?: () => void;
	onManageExpressions?: () => void;
	sheetContext?: CharacterSheetContextResponse | null;
	onSubmitAction?: () => void;
	submitLabel?: string;
	submitPending?: boolean;
	identityHeaderSlot?: ReactNode;
	children?: ReactNode;
};

export type RuleBackgroundSource = "profile" | "sheet";

export type RuleStateBar = {
	key: string;
	label: string;
	current: number;
	max: number;
	barClassName: string;
};

/** 战斗地图 token 上的条/图标用的语义色阶：地图引擎把它映射到全站 CSS 颜色 token，规则只声明语义 */
export type RuleTokenTone =
	| "danger"
	| "warning"
	| "success"
	| "info"
	| "accent"
	| "tertiary";

/** token 上可显示的一根资源条（规则定义，键存进 `TokenData.bars`） */
export type RuleTokenBarField = {
	key: string;
	label: string;
	tone: RuleTokenTone;
};

export type RuleTokenBarValue = { current: number; max: number };

export type RuleTokenBarEditInput =
	| { mode: "absolute"; value: number }
	| { mode: "delta"; amount: number };

export type RuleTokenBarEditPlan = {
	value: number;
	edit: Record<string, unknown>;
};

export type RuleTokenBarEdit = (
	state: unknown,
	key: string,
	input: RuleTokenBarEditInput,
) => RuleTokenBarEditPlan | null;

/** 规则提供的 token 资源条：可选字段与当前值；通用地图代码只经此读取，不认识具体规则字段 */
export type RuleTokenBars = {
	fields: () => RuleTokenBarField[];
	/** 新放置的 token 默认显示的条（按显示顺序） */
	defaultKeys: () => string[];
	/**
	 * 从人物的团内状态（完整状态或按可见性裁剪后的公开状态）读取某根条的当前/最大值；
	 * 状态里没有该字段（例如玩家看不到的 NPC 数值）返回 null，地图上不显示这根条。
	 */
	read: (state: unknown, key: string) => RuleTokenBarValue | null;
	edit?: RuleTokenBarEdit;
};

/** 一种可显示在 token 上的状态（规则状态标记的图标与标签，id 存进 `TokenData.statusIds`） */
export type RuleStatusEffect = {
	id: string;
	label: string;
	icon: LucideIcon;
	tone: RuleTokenTone;
	stateOnly?: boolean;
};

export type RuleStatusEffects = {
	list: () => RuleStatusEffect[];
	/** 人物当前团内状态里已生效的状态 id（自动显示，与手动标记合并） */
	activeIds: (state: unknown) => string[];
	stateEffects?: (state: unknown) => RuleStatusEffect[];
};

export type RuleSummaryMetric = {
	key: string;
	label: string;
	value: string;
	tone?: "default";
};
export type RuleSheetOverview = { label: string; value: string };

export type RuleSheetViewerProps = {
	sheet: unknown;
	background: string;
	sheetContext?: CharacterSheetContextResponse | null;
	history?: CharacterHistoryResponse | null;
};

export type RuleSessionSheetProps = {
	target: SnapshotCharacter;
	characters: SnapshotCharacter[];
	isGm: boolean;
	canPerform: boolean;
	ruleState: unknown;
	search: string;
	onSearchChange: (search: string) => void;
	onPerform: (skillKey: string, options?: unknown, label?: string) => void;
};

export type RuleDiceTrayProps = {
	active: boolean;
	character?: SnapshotCharacter;
	characterId?: string | null;
	characters: SnapshotCharacter[];
	gm: boolean;
	disabled: boolean;
	hidden: boolean;
	onHiddenChange: (hidden: boolean) => void;
	ruleState: unknown;
	onSubmitted?: () => void;
	onError: (message: string) => void;
};

export type RuleCheckPanelProps = {
	characters: SnapshotCharacter[];
	ruleState: unknown;
	onClose: () => void;
};

export type RuleStateEditorProps = {
	character: SnapshotCharacter;
	onClose: () => void;
};

export type RuleCheckEvent = {
	skillKey: string;
	characterId?: string;
	result: Record<string, unknown>;
};

export type RuleCheckEventView = {
	check: ChatCheckView;
	summaryText: string;
	roleLabel: string;
};

export type RuleCheckDiceAnimation =
	| Omit<
			Extract<DiceAnimationRequest, { kind: "roll" }>,
			"id" | "eventId" | "skin"
	  >
	| Omit<
			Extract<DiceAnimationRequest, { kind: "check" }>,
			"id" | "eventId" | "skin"
	  >;

export type RuleCheckCardProps = {
	check: ChatCheckView;
	speakerName: string;
	time: string;
	eventId?: number;
	className?: string;
	luckCharacter?: SnapshotCharacter;
};

export type LuckSpendOption = {
	points: number;
	outcome: string;
	label: string;
	success: boolean;
};

/** 规则提供的回合/战斗顺序操作区；通用 TurnTrackerPanel 把它放在顺序列表下方 */
export type RuleTurnTrackerControlsProps = {
	/** 当前请求者可见的回合视图；回合未开始时为 null */
	view: TurnTrackerView | null;
	isGm: boolean;
	characters: SnapshotCharacter[];
	/** 本团所有可见角色里属于当前玩家认领的角色 ID（GM 为空） */
	ownCharacterIds: readonly string[];
	/** 规则运行态（GM 为完整状态，其他人为已过滤版本） */
	ruleState: unknown;
};

/** 规则专属结算事件（`rule:event`）在聊天区/历史中的展示 */
export type RuleEventView = {
	groupedRequestIds?: string[];
	/** 系统消息发言人（通常是角色名） */
	speaker: string;
	body: string;
};

export type RuleEventInput = {
	kind: string;
	characterId?: string;
	payload: unknown;
};

export type RuleEventCardProps = {
	event: RuleEventInput;
	isGm?: boolean;
	results: ReadonlyMap<string, string>;
	pendingIds: ReadonlySet<string>;
	respond: (requestId: string) => void;
};

export type RuleComponent = {
	senses?: RuleSenses;
	parseDiceCommand?: (text: string) =>
		| { kind: "check"; skillKey: string; options: unknown }
		| { kind: "action"; action: string; input: unknown }
		| null;
	regionActions?: readonly { id: string; label: string }[];
	prepareContent?: () => Promise<void>;
	metadata: RuleMetadata;
	/** 界面用短名（如 “CoC 7e”），用于规则切换等紧凑位置 */
	shortName: string;
	createEmptySheet: () => unknown;
	creationEditor: (props: RuleCreationEditorProps) => ReactNode;
	sheetViewer: ComponentType<RuleSheetViewerProps>;
	creationTitle?: () => string;
	unfinishedCreationText?: () => string;
	backgroundSource: RuleBackgroundSource;
	parseSheet: (value: unknown) => unknown | null;
	parseSheetJson: (json: string) => unknown | null;
	skillLabel: (key: string) => string;
	attributeEntries: (
		sheet: unknown,
	) => Array<{ key: string; label: string; value: number }>;
	attributeLabel: (key: string) => string | null;
	attributePair: (
		key: string,
	) => { key: string; label: string; abbr: string } | null;
	skillEntries: (sheet: unknown) => Array<{ key: string; value: number }>;
	summaryMetrics: (sheet: unknown) => RuleSummaryMetric[];
	sheetOverview: (sheet: unknown) => RuleSheetOverview[];
	stateSummary: (state: unknown) => string | null;
	statusLabelsOfState: (state: unknown) => string[];
	stateBars: (state: unknown) => RuleStateBar[];
	publicStateOptions: () => Array<{ value: string; label: string }>;
	/** 战斗地图的测量策略（标尺 / 模板的距离规则、单位、档位与覆盖方式）；缺省则用中性策略（精确距离） */
	measurementPolicy?: MeasurementPolicy;
	/** 战斗地图 token 的资源条；缺省则 token 不显示条 */
	tokenBars?: RuleTokenBars;
	/** 战斗地图 token 的状态图标；缺省则 token 不显示状态 */
	statusEffects?: RuleStatusEffects;
	stateFieldLabel: (key: string) => string;
	stateHealthScore: (state: unknown) => number;
	gmStateSummaryLines: (state: unknown) => string[];
	sessionSheet: ComponentType<RuleSessionSheetProps>;
	diceTray: ComponentType<RuleDiceTrayProps>;
	checkPanel: ComponentType<RuleCheckPanelProps>;
	stateEditor: ComponentType<RuleStateEditorProps>;
	formatCheckRequest: (request: CheckRequestDto) => string;
	formatCheckEvent: (event: RuleCheckEvent) => RuleCheckEventView;
	buildCheckDiceAnimation: (
		result: Record<string, unknown>,
	) => RuleCheckDiceAnimation | null;
	renderCheckCardExtra?: ComponentType<RuleCheckCardProps>;
	/**
	 * 回合/战斗顺序的操作区（开始、推进、结束、增删参战者等）；声明即表示本规则支持回合追踪，
	 * 通用 TurnTrackerPanel 负责渲染视图与入口。
	 */
	turnTrackerControls?: ComponentType<RuleTurnTrackerControlsProps>;
	/** Optional player label for rule information shown in the turn tracker, even outside encounters. */
	playerTurnTrackerLabel?: (ruleState: unknown) => string | null;
	/** 资料库条目详情；缺省由通用资料库以字段表展示条目 data */
	contentEntryView?: ComponentType<{ entry: ContentEntryDto }>;
	/** 渲染本规则的 `rule:event`；不识别的 kind 返回 null */
	ruleEventCard?: ComponentType<RuleEventCardProps>;
	formatRuleEvent: (event: RuleEventInput) => RuleEventView | null;
	/** 渲染历史中已不再产生的旧版事件类型（如旧 `luck:recovered`）；不识别返回 null */
	formatLegacyEvent?: (
		type: string,
		payload: Record<string, unknown>,
	) => RuleEventView | null;
	capabilities?: {
		luck?: {
			/** 幸运在界面上的名称（由规则的 i18n 提供） */
			label: () => string;
			readCurrent: (state: unknown) => number | null;
			spendOptions: (check: unknown, current: number) => LuckSpendOption[];
			recover: (characterId: string) => boolean;
		};
		/** 理智：通用面板只经此能力渲染理智相关信息 */
		sanity?: {
			label: () => string;
			readCurrent: (state: unknown) => number | null;
		};
		/** 技能成长：团后成长确认等 UI 只在规则声明此能力时出现 */
		growth?: {
			/** 当前团内状态里待确认的成长标记；hidden 为暗骰标记，仅 GM 可见 */
			marks: (state: unknown) => { visible: string[]; hidden: string[] };
		};
		excelImport?: {
			previewAttributes: (
				sheet: unknown,
			) => Array<{ label: string; value: number }>;
		};
		sheetBackground?: {
			/** 以结构化 UI 渲染规则专属背景字段，替代纯文本摘要拼接 */
			renderSummary: ComponentType<{ sheet: unknown }>;
			/** 剥离旧版自动拼接的摘要文本，保留玩家独立书写的详细背景描述 */
			extractDetailedBackground?: (
				sheet: unknown,
				rawBackground: string,
			) => string;
		};
		/** 车卡属性生成方式（GM 在提交链接上设定，服务端掷骰） */
		characterCreation?: {
			optionsEditor: ComponentType<RuleCreationOptionsEditorProps>;
			describeOptions: (options: unknown) => string | null;
			reviewSummary: ComponentType<RuleCreationReviewProps>;
		};
	};
};
