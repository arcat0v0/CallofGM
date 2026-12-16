/**
 * 新建地图场景向导的纯逻辑：草稿、各步校验、默认网格（来自规则的测量策略）、
 * 由媒体元数据得出底图层、可复用的模组素材、以及最终提交的请求体。
 * 不依赖 React / Pixi，可单测。
 */
import {
	type CreateSceneRequest,
	type MapGridConfig,
	MapConfig,
	type MapMediaLayer,
	type MeasurementPolicy,
	type MediaAssetMetadata,
	type SceneDto,
} from "@cogm/shared";

export const WIZARD_STEPS = ["background", "grid", "review"] as const;
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** 向导里编辑的网格字段（与 `MapGridConfig` 同名同义） */
export type GridDraft = Pick<
	MapGridConfig,
	"type" | "size" | "distance" | "units" | "color" | "alpha" | "offsetX" | "offsetY"
>;

export interface WizardDraft {
	name: string;
	/** 仅在显式选择空白网格时允许无底图，区别于素材仍在读取。 */
	blank?: boolean;
	/** 已选好且尺寸已知的底图；`null` 表示还没选 / 还在读取 */
	background: MapMediaLayer | null;
	grid: GridDraft;
	/** 画布四周留白占场景尺寸的比例（0–0.5） */
	padding: number;
}

/** 新建地图的默认格子像素尺寸（对齐前的起点） */
export const DEFAULT_GRID_SIZE = 100;
export const DEFAULT_PADDING = 0.25;

/** 规则测量策略里向导用到的部分 */
export type GridPolicy = Pick<MeasurementPolicy, "defaultDistance" | "defaultUnits">;

/**
 * 默认网格：每格代表的距离与单位取自规则的测量策略（如跑团用米、龙与地下城用尺），
 * 没有策略（规则未知）时退回 5 尺的通用默认值。
 */
export function defaultGridDraft(policy?: GridPolicy | null): GridDraft {
	const base = MapConfig.parse({}).grid;
	return {
		type: "square",
		size: DEFAULT_GRID_SIZE,
		distance: policy?.defaultDistance ?? base.distance,
		units: policy?.defaultUnits ?? base.units,
		color: base.color,
		alpha: base.alpha,
		offsetX: 0,
		offsetY: 0,
	};
}

export function createDraft(policy?: GridPolicy | null): WizardDraft {
	return {
		name: "",
		background: null,
		grid: defaultGridDraft(policy),
		padding: DEFAULT_PADDING,
	};
}

/** 空白画布为深色，网格采用亮线。颜色与透明度作为地图数据保存，可在下一步覆盖。 */
export function blankGridDraft(draft: WizardDraft): WizardDraft {
	return {
		...draft,
		blank: true,
		background: null,
		grid: { ...draft.grid, color: "#ffffff", alpha: 0.2 },
	};
}

// ---------- 校验 ----------

export type FieldError = "required" | "range" | "color";
export type GridField =
	| "size"
	| "distance"
	| "units"
	| "color"
	| "alpha"
	| "offsetX"
	| "offsetY"
	| "padding";
export type GridErrors = Partial<Record<GridField, FieldError>>;

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const LIMITS = {
	size: { min: 10, max: 1000 },
	distance: { min: 0, max: 10_000 },
	offset: 1_000_000,
	units: 16,
	media: 32_768,
} as const;

function numberError(
	value: number,
	inRange: (value: number) => boolean,
): FieldError | undefined {
	if (!Number.isFinite(value)) {
		return "required";
	}
	return inRange(value) ? undefined : "range";
}

/** 网格步骤的字段校验；返回空对象表示可以继续 */
export function validateGrid(grid: GridDraft, padding: number): GridErrors {
	const errors: GridErrors = {};
	const set = (field: GridField, error: FieldError | undefined) => {
		if (error) {
			errors[field] = error;
		}
	};
	set(
		"size",
		numberError(grid.size, (v) => v >= LIMITS.size.min && v <= LIMITS.size.max),
	);
	set(
		"distance",
		numberError(grid.distance, (v) => v > LIMITS.distance.min && v <= LIMITS.distance.max),
	);
	const units = grid.units.trim();
	set(
		"units",
		units === "" ? "required" : units.length > LIMITS.units ? "range" : undefined,
	);
	set("color", HEX_COLOR.test(grid.color) ? undefined : "color");
	set(
		"alpha",
		numberError(grid.alpha, (v) => v >= 0 && v <= 1),
	);
	set(
		"offsetX",
		numberError(grid.offsetX, (v) => Math.abs(v) <= LIMITS.offset),
	);
	set(
		"offsetY",
		numberError(grid.offsetY, (v) => Math.abs(v) <= LIMITS.offset),
	);
	set(
		"padding",
		numberError(padding, (v) => v >= 0 && v <= 0.5),
	);
	return errors;
}

export type BackgroundError = "missing" | "size";

/** 底图步骤：必须选定素材，且宽高已读到（1–32768 的整数） */
export function validateBackground(
	background: MapMediaLayer | null,
): BackgroundError | null {
	if (!background) {
		return "missing";
	}
	const sizeOk = (value: number) =>
		Number.isInteger(value) && value >= 1 && value <= LIMITS.media;
	return sizeOk(background.width) && sizeOk(background.height) ? null : "size";
}

/** 当前步骤能否进入下一步 */
export function canAdvance(step: WizardStep, draft: WizardDraft): boolean {
	switch (step) {
		case "background":
			return validateBackground(draft.background) === null;
		case "grid":
			return Object.keys(validateGrid(draft.grid, draft.padding)).length === 0;
		case "review":
			return (
				(draft.blank && draft.background === null || validateBackground(draft.background) === null) &&
				Object.keys(validateGrid(draft.grid, draft.padding)).length === 0
			);
	}
}

export function nextStep(step: WizardStep): WizardStep {
	const index = WIZARD_STEPS.indexOf(step);
	return WIZARD_STEPS[Math.min(WIZARD_STEPS.length - 1, index + 1)] as WizardStep;
}

export function previousStep(step: WizardStep): WizardStep {
	const index = WIZARD_STEPS.indexOf(step);
	return WIZARD_STEPS[Math.max(0, index - 1)] as WizardStep;
}

// ---------- 配置与请求体 ----------

/** 草稿 → 地图配置；草稿不合法（输入到一半）时返回 null，实时预览沿用上一次的合法配置 */
export function tryBuildMapConfig(draft: WizardDraft): MapConfig | null {
	const parsed = MapConfig.safeParse({
		grid: { ...draft.grid, units: draft.grid.units.trim() },
		background: draft.background,
		padding: draft.padding,
	});
	return parsed.success ? parsed.data : null;
}

export function buildMapConfig(draft: WizardDraft): MapConfig {
	const config = tryBuildMapConfig(draft);
	if (!config) {
		throw new Error("Wizard draft is not a valid map configuration");
	}
	return config;
}

/** 场景名留空时的默认名（由调用方传入本地化文案） */
export function buildCreateSceneRequest(
	draft: WizardDraft,
	options: { sortOrder: number; fallbackName: string },
): CreateSceneRequest {
	return {
		name: draft.name.trim() || options.fallbackName,
		sortOrder: options.sortOrder,
		kind: "map",
		map: buildMapConfig(draft),
	};
}

// ---------- 底图素材 ----------

export interface MediaHints {
	/** 浏览器本地判断的类别（上传的文件 MIME） */
	kind?: "image" | "video" | null;
	/** 浏览器解码得到的尺寸（`/meta` 读不到时的回退，目前只有图片能解码） */
	size?: { width: number; height: number } | null;
}

/**
 * 由素材元数据（`/media/:id/meta`）得出底图层：元数据优先，缺失的类别 / 尺寸用浏览器侧提示补齐。
 * 音频 / 其他类别或尺寸仍未知时返回 null，向导据此让用户手填尺寸或换一个素材。
 */
export function backgroundFromMeta(
	assetId: string,
	meta: MediaAssetMetadata | null,
	hints: MediaHints = {},
): MapMediaLayer | null {
	const metaKind = meta?.kind;
	if (metaKind === "audio" || metaKind === "other") {
		return null;
	}
	const kind = metaKind ?? hints.kind ?? null;
	const width = meta?.width ?? hints.size?.width;
	const height = meta?.height ?? hints.size?.height;
	if (!kind || !width || !height) {
		return null;
	}
	return { assetId, kind, width, height };
}

/** 视频无法在浏览器里便宜地解码尺寸，只有图片需要浏览器回退 */
export function needsBrowserDecode(
	meta: MediaAssetMetadata | null,
	kind: "image" | "video" | null,
): boolean {
	return kind !== "video" && !(meta?.width && meta?.height);
}

export interface BackgroundCandidate {
	assetId: string;
	/** 来自哪个场景（列表里的副标题） */
	sceneName: string;
	/** 已知的媒体类别；`null` 表示要读 `/meta` 才知道 */
	kind: "image" | "video" | null;
	/** 已知的像素尺寸；`null` 表示要读 `/meta` */
	size: { width: number; height: number } | null;
}

/**
 * 模组里已有的、可直接当底图用的素材：地图场景的底图（类别与尺寸已知）与舞台场景的背景图。
 * 同一素材只列一次，地图底图优先。
 */
export function collectBackgroundCandidates(
	scenes: readonly Pick<SceneDto, "id" | "name" | "kind" | "bgAssetId" | "map">[],
): BackgroundCandidate[] {
	const seen = new Map<string, BackgroundCandidate>();
	for (const scene of scenes) {
		const layer = scene.kind === "map" ? scene.map?.background : null;
		if (layer && !seen.has(layer.assetId)) {
			seen.set(layer.assetId, {
				assetId: layer.assetId,
				sceneName: scene.name,
				kind: layer.kind,
				size: { width: layer.width, height: layer.height },
			});
		}
	}
	for (const scene of scenes) {
		if (scene.bgAssetId && !seen.has(scene.bgAssetId)) {
			seen.set(scene.bgAssetId, {
				assetId: scene.bgAssetId,
				sceneName: scene.name,
				kind: "image",
				size: null,
			});
		}
	}
	return [...seen.values()];
}

/** 下一个场景的排序值：排在现有场景之后 */
export function nextSortOrder(scenes: readonly Pick<SceneDto, "sortOrder">[]): number {
	return scenes.reduce((max, scene) => Math.max(max, scene.sortOrder), -1) + 1;
}
