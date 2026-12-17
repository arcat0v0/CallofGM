import type { MapPoint } from "@cogm/shared";
import type { MapViewInfo } from "../engine/layers";
import type { MapToolMode } from "../engine/tools";
import type { TokenDoc } from "../tokens/token-geometry";

export const MAX_SPEECH_BUBBLE_CHARS = 96;
export const MAX_ACTIVE_SPEECH_BUBBLES = 6;
export const SPEECH_BUBBLE_MIN_MS = 4_500;
export const SPEECH_BUBBLE_MAX_MS = 9_000;
const SPEECH_BUBBLE_PER_CHAR_MS = 70;
const BUBBLE_EDGE_MARGIN_PX = 12;
const BUBBLE_TOKEN_GAP_PX = 10;

export interface ActiveSpeechBubble {
	id: string;
	tokenId: string;
	characterId: string;
	speakerName: string;
	text: string;
	createdAt: number;
	expiresAt: number;
}

/** 格式化气泡正文：合并多余换行并按字符数截断 */
export function formatSpeechBubbleText(raw: string): string {
	const compact = raw.replace(/\s+/g, " ").trim();
	const chars = [...compact];
	if (chars.length <= MAX_SPEECH_BUBBLE_CHARS) {
		return compact;
	}
	return `${chars.slice(0, MAX_SPEECH_BUBBLE_CHARS - 1).join("")}…`;
}

export function speechBubbleDurationMs(text: string): number {
	const chars = [...text].length;
	return Math.min(
		SPEECH_BUBBLE_MAX_MS,
		Math.max(
			SPEECH_BUBBLE_MIN_MS,
			SPEECH_BUBBLE_MIN_MS + chars * SPEECH_BUBBLE_PER_CHAR_MS,
		),
	);
}

/**
 * 在当前楼层已通过可见性过滤（图层/隐藏/隐形/视野/迷雾）的棋子中，
 * 按 characterId 寻找唯一合适的发言棋子；存在多枚无主次歧义的棋子时返回 null。
 */
export function findSpeechToken(
	visible: readonly TokenDoc[],
	characterId: string,
): TokenDoc | null {
	const matches = visible.filter((token) => token.characterId === characterId);
	if (matches.length === 0) {
		return null;
	}
	if (matches.length === 1) {
		return matches[0] ?? null;
	}
	const linked = matches.filter((token) => token.linked);
	if (linked.length === 1) {
		return linked[0] ?? null;
	}
	return null;
}

/** 更新活跃气泡列表：同棋子替换为最新一句，超出上限淘汰最旧一条 */
export function upsertSpeechBubble(
	current: readonly ActiveSpeechBubble[],
	next: ActiveSpeechBubble,
): ActiveSpeechBubble[] {
	const filtered = current.filter((item) => item.tokenId !== next.tokenId);
	const merged = [...filtered, next];
	if (merged.length <= MAX_ACTIVE_SPEECH_BUBBLES) {
		return merged;
	}
	return merged.slice(merged.length - MAX_ACTIVE_SPEECH_BUBBLES);
}

export interface CameraFollowGuardInput {
	enabled: boolean;
	toolMode: MapToolMode;
	tokenDragging: boolean;
	pointerActive: boolean;
	rulerActive: boolean;
}

/** 用户正在拖动、测量、编辑或按住操作画布时不抢镜头 */
export function shouldAutoFollowCamera(input: CameraFollowGuardInput): boolean {
	if (!input.enabled) {
		return false;
	}
	if (input.tokenDragging || input.pointerActive || input.rulerActive) {
		return false;
	}
	return input.toolMode === "select" || input.toolMode === "target";
}

export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

export interface SpeechBubbleLayoutInput {
	tokenCenter: MapPoint;
	tokenSize: { width: number; height: number };
	view: Pick<MapViewInfo, "view" | "visible" | "screen">;
	maxWidth?: number;
	estimatedHeight?: number;
	margin?: number;
	gap?: number;
}

export interface SpeechBubbleLayout {
	visible: boolean;
	left: number;
	top: number;
	width: number;
	side: "above" | "below";
	/** 气泡尖角相对气泡左缘的像素偏移 */
	tailLeft: number;
}

/**
 * 将世界坐标中的棋子气泡映射到画布屏幕坐标：
 * 优先位于棋子上方，顶部空间不足时翻到名牌下方，并夹取在画布安全边距内避免裁切。
 */
export function placeSpeechBubble(
	input: SpeechBubbleLayoutInput,
): SpeechBubbleLayout {
	const { screen, visible } = input.view;
	const scale = Math.max(input.view.view.scale, 1e-6);
	const margin = input.margin ?? BUBBLE_EDGE_MARGIN_PX;
	const gap = input.gap ?? BUBBLE_TOKEN_GAP_PX;
	const width = Math.max(
		120,
		Math.min(input.maxWidth ?? 248, screen.width - margin * 2),
	);
	const height = input.estimatedHeight ?? 76;

	if (screen.width <= margin * 2 || screen.height <= margin * 2) {
		return {
			visible: false,
			left: margin,
			top: margin,
			width,
			side: "above",
			tailLeft: width / 2,
		};
	}

	const cx = (input.tokenCenter.x - visible.x) * scale;
	const cy = (input.tokenCenter.y - visible.y) * scale;
	const halfW = (input.tokenSize.width / 2) * scale;
	const halfH = (input.tokenSize.height / 2) * scale;

	// 棋子完全移出视口外时隐藏气泡，避免吸附在画布边缘造成误导
	if (
		cx + halfW < 0 ||
		cx - halfW > screen.width ||
		cy + halfH < 0 ||
		cy - halfH > screen.height
	) {
		return {
			visible: false,
			left: margin,
			top: margin,
			width,
			side: "above",
			tailLeft: width / 2,
		};
	}

	const topEdge = cy - halfH;
	const bottomEdge = cy + halfH;
	const nameplateAllowance = Math.max(26, input.tokenSize.height * 0.4 * scale);
	const aboveSpace = topEdge - margin;
	const belowSpace = screen.height - margin - (bottomEdge + nameplateAllowance);
	const needed = height + gap;

	let side: "above" | "below";
	if (aboveSpace >= needed) {
		side = "above";
	} else if (belowSpace >= needed) {
		side = "below";
	} else {
		side = aboveSpace >= belowSpace ? "above" : "below";
	}

	const maxLeft = Math.max(margin, screen.width - margin - width);
	const left = Math.min(maxLeft, Math.max(margin, cx - width / 2));

	const idealTop =
		side === "above"
			? topEdge - gap - height
			: bottomEdge + nameplateAllowance + gap;
	const maxTop = Math.max(margin, screen.height - margin - height);
	const top = Math.min(maxTop, Math.max(margin, idealTop));

	const tailPadding = 16;
	const tailLeft = Math.min(
		Math.max(tailPadding, width - tailPadding),
		Math.max(tailPadding, cx - left),
	);

	return {
		visible: true,
		left,
		top,
		width,
		side,
		tailLeft,
	};
}
