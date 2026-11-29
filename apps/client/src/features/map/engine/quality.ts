/**
 * 地图画质分档（纯逻辑，不依赖 Pixi，可单测）。
 * 自动检测只看设备信号；玩家可手动覆盖，偏好存 localStorage（见 `stores/map-quality-store`）。
 */

export const MAP_QUALITY_TIERS = ["low", "medium", "high"] as const;
export type MapQualityTier = (typeof MAP_QUALITY_TIERS)[number];

export const MAP_QUALITY_PREFERENCES = ["auto", ...MAP_QUALITY_TIERS] as const;
export type MapQualityPreference = (typeof MAP_QUALITY_PREFERENCES)[number];

export function isMapQualityPreference(
	value: unknown,
): value is MapQualityPreference {
	return (
		typeof value === "string" &&
		(MAP_QUALITY_PREFERENCES as readonly string[]).includes(value)
	);
}

export interface DeviceSignals {
	devicePixelRatio: number;
	/** `navigator.hardwareConcurrency`；不可读时为 undefined */
	hardwareConcurrency?: number;
	/** `navigator.deviceMemory`（GB，仅部分浏览器提供） */
	deviceMemory?: number;
	/** 主指针为粗糙指针（触屏） */
	coarsePointer: boolean;
}

export function readDeviceSignals(): DeviceSignals {
	if (typeof window === "undefined") {
		return { devicePixelRatio: 1, coarsePointer: false };
	}
	const nav = navigator as Navigator & { deviceMemory?: number };
	return {
		devicePixelRatio: window.devicePixelRatio || 1,
		hardwareConcurrency: nav.hardwareConcurrency,
		deviceMemory: nav.deviceMemory,
		coarsePointer:
			typeof window.matchMedia === "function" &&
			window.matchMedia("(pointer: coarse)").matches,
	};
}

/** 按设备信号打分后分档：核心数、内存、触屏各自加减分；触屏设备不会自动选 high */
export function detectQualityTier(signals: DeviceSignals): MapQualityTier {
	let score = 0;
	const cores = signals.hardwareConcurrency;
	if (cores !== undefined) {
		if (cores >= 8) score += 1;
		else if (cores <= 2) score -= 2;
		else if (cores <= 4) score -= 1;
	}
	const memory = signals.deviceMemory;
	if (memory !== undefined) {
		if (memory >= 8) score += 1;
		else if (memory <= 2) score -= 2;
		else if (memory <= 4) score -= 1;
	}
	if (signals.coarsePointer) {
		score -= 1;
	}
	if (score <= -2) return "low";
	// 触屏设备（手机/平板）最高到 medium：发热与续航比锐度更重要，需要时可手动调高
	if (score >= 1 && !signals.coarsePointer) return "high";
	return "medium";
}

export function resolveQualityTier(
	preference: MapQualityPreference,
	signals: DeviceSignals,
): MapQualityTier {
	return preference === "auto" ? detectQualityTier(signals) : preference;
}

export interface QualityProfile {
	tier: MapQualityTier;
	/** 渲染分辨率上限（相对 CSS 像素） */
	maxResolution: number;
	antialias: boolean;
	/** 帧率上限，0 为不限 */
	maxFps: number;
	/** 底图只用 2048 预览图，不加载原图与瓦片 */
	previewOnly: boolean;
	/** 瓦片纹理缓存上限（张）；同屏可见的瓦片不会被淘汰 */
	tileCache: number;
	/** 同屏瓦片数超过该值时放弃瓦片、退回预览图 */
	maxVisibleTiles: number;
	/** 视频底图的纹理刷新率，0 为逐帧 */
	videoUpdateFps: number;
}

export const QUALITY_PROFILES: Readonly<Record<MapQualityTier, QualityProfile>> =
	{
		low: {
			tier: "low",
			maxResolution: 1,
			antialias: false,
			maxFps: 30,
			previewOnly: true,
			tileCache: 0,
			maxVisibleTiles: 0,
			videoUpdateFps: 24,
		},
		medium: {
			tier: "medium",
			maxResolution: 1.5,
			antialias: false,
			maxFps: 0,
			previewOnly: false,
			tileCache: 4,
			maxVisibleTiles: 4,
			videoUpdateFps: 0,
		},
		high: {
			tier: "high",
			maxResolution: 2,
			antialias: true,
			maxFps: 0,
			previewOnly: false,
			tileCache: 8,
			maxVisibleTiles: 6,
			videoUpdateFps: 0,
		},
	};

export function qualityProfile(tier: MapQualityTier): QualityProfile {
	return QUALITY_PROFILES[tier];
}

/** 实际渲染分辨率：设备像素比按档位封顶 */
export function resolveResolution(
	profile: QualityProfile,
	devicePixelRatio: number,
): number {
	return Math.max(1, Math.min(devicePixelRatio, profile.maxResolution));
}
