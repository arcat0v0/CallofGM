import type { MapPoint } from "@cogm/shared";
import { Container, Graphics, Text } from "pixi.js";

export interface LabelSize {
	width: number;
	height: number;
}

export interface ScreenRect {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export type LabelPlacement = (size: LabelSize) => MapPoint | null;

export interface TokenLabelPlacementInput {
	center: MapPoint;
	tokenSize: { width: number; height: number };
	labelSize: LabelSize;
	viewScale: number;
	visible: { x: number; y: number; width: number; height: number };
	gap?: number;
	margin?: number;
}

export interface TokenLabelPlacement {
	at: MapPoint;
	side: "above" | "below";
}

export const TOKEN_LABEL_GAP_PX = 8;
export const LABEL_EDGE_MARGIN_PX = 8;

export function placeTokenLabel(
	input: TokenLabelPlacementInput,
): TokenLabelPlacement {
	const scale = Math.max(input.viewScale, 1e-6);
	const gap = input.gap ?? TOKEN_LABEL_GAP_PX;
	const margin = input.margin ?? LABEL_EDGE_MARGIN_PX;
	const screenWidth = input.visible.width * scale;
	const screenHeight = input.visible.height * scale;
	const centerX = (input.center.x - input.visible.x) * scale;
	const centerY = (input.center.y - input.visible.y) * scale;
	const halfTokenHeight = (input.tokenSize.height / 2) * scale;
	const halfLabelWidth = input.labelSize.width / 2;
	const halfLabelHeight = input.labelSize.height / 2;
	const topEdge = centerY - halfTokenHeight;
	const bottomEdge = centerY + halfTokenHeight;
	const aboveSpace = topEdge - margin;
	const belowSpace = screenHeight - margin - bottomEdge;
	const needed = gap + input.labelSize.height;
	let side: TokenLabelPlacement["side"];
	if (aboveSpace >= needed) {
		side = "above";
	} else if (belowSpace >= needed) {
		side = "below";
	} else {
		side = aboveSpace >= belowSpace ? "above" : "below";
	}
	const idealY =
		side === "above"
			? topEdge - gap - halfLabelHeight
			: bottomEdge + gap + halfLabelHeight;
	const minY = margin + halfLabelHeight;
	const maxY = screenHeight - margin - halfLabelHeight;
	const minX = margin + halfLabelWidth;
	const maxX = screenWidth - margin - halfLabelWidth;
	const x =
		minX > maxX ? (minX + maxX) / 2 : Math.min(maxX, Math.max(minX, centerX));
	const y =
		minY > maxY ? (minY + maxY) / 2 : Math.min(maxY, Math.max(minY, idealY));
	return {
		side,
		at: {
			x: input.visible.x + x / scale,
			y: input.visible.y + y / scale,
		},
	};
}

export function screenRectCentered(
	cx: number,
	cy: number,
	size: LabelSize,
): ScreenRect {
	return {
		left: cx - size.width / 2,
		top: cy - size.height / 2,
		right: cx + size.width / 2,
		bottom: cy + size.height / 2,
	};
}

export function rectsOverlap(
	a: ScreenRect,
	b: ScreenRect,
	pad = 0,
): boolean {
	return !(
		a.right + pad <= b.left ||
		a.left - pad >= b.right ||
		a.bottom + pad <= b.top ||
		a.top - pad >= b.bottom
	);
}

/** 主棋子本体与其下方名牌在屏幕坐标系下的避让区域 */
export function tokenExclusionRect(input: {
	center: MapPoint;
	tokenSize: { width: number; height: number };
	viewScale: number;
	visible: { x: number; y: number; width: number; height: number };
	padding?: number;
}): ScreenRect {
	const scale = Math.max(input.viewScale, 1e-6);
	const pad = input.padding ?? 6;
	const cx = (input.center.x - input.visible.x) * scale;
	const cy = (input.center.y - input.visible.y) * scale;
	const halfW = (input.tokenSize.width / 2) * scale;
	const halfH = (input.tokenSize.height / 2) * scale;
	// 覆盖名牌与状态条区域（名牌位于棋子底边下方，字号随格距缩放）
	const nameplateAllowance = Math.max(28, input.tokenSize.height * 0.42 * scale);
	return {
		left: cx - halfW - pad,
		top: cy - halfH - pad,
		right: cx + halfW + pad,
		bottom: cy + halfH + nameplateAllowance + pad,
	};
}

export interface DragSegmentLabelPlacementInput {
	from: MapPoint;
	to: MapPoint;
	labelSize: LabelSize;
	viewScale: number;
	visible: { x: number; y: number; width: number; height: number };
	avoid: readonly ScreenRect[];
	/** 阻挡段优先尝试更宽侧移以保留阻挡反馈 */
	blocked?: boolean;
	margin?: number;
}

export interface DragSegmentLabelPlacement {
	at: MapPoint;
	rect: ScreenRect;
}

/**
 * 拖动尺分段标签排布：优先放在段中点上方，若与主棋子/名牌/总距标签/已有分段标签重叠，
 * 依次沿线段或法向寻找紧邻空位；短段实在无空间时返回 null 隐藏冗余分段数字。
 */
export function placeDragSegmentLabel(
	input: DragSegmentLabelPlacementInput,
): DragSegmentLabelPlacement | null {
	const scale = Math.max(input.viewScale, 1e-6);
	const margin = input.margin ?? LABEL_EDGE_MARGIN_PX;
	const screenW = input.visible.width * scale;
	const screenH = input.visible.height * scale;
	const fx = (input.from.x - input.visible.x) * scale;
	const fy = (input.from.y - input.visible.y) * scale;
	const tx = (input.to.x - input.visible.x) * scale;
	const ty = (input.to.y - input.visible.y) * scale;
	const dx = tx - fx;
	const dy = ty - fy;
	const len = Math.hypot(dx, dy);
	if (len < 1) {
		return null;
	}
	const midX = (fx + tx) / 2;
	const midY = (fy + ty) / 2;
	const nx = -dy / len;
	const ny = dx / len;
	const sideOffset = Math.max(input.labelSize.height * 0.85, 16);

	const candidates: Array<{ x: number; y: number }> = [
		{ x: midX, y: midY - 12 },
		{ x: midX, y: midY },
	];
	if (len >= input.labelSize.height * 1.4 || input.blocked) {
		for (const t of [0.32, 0.68, 0.22, 0.78]) {
			candidates.push({ x: fx + dx * t, y: fy + dy * t });
		}
		candidates.push(
			{ x: midX + nx * sideOffset, y: midY + ny * sideOffset },
			{ x: midX - nx * sideOffset, y: midY - ny * sideOffset },
		);
	}
	if (input.blocked) {
		const wideOffset = Math.max(input.labelSize.width * 0.65, 36);
		candidates.push(
			{ x: midX + nx * wideOffset, y: midY + ny * wideOffset },
			{ x: midX - nx * wideOffset, y: midY - ny * wideOffset },
			{ x: fx + dx * 0.15, y: fy + dy * 0.15 },
		);
	}

	const fitsViewport = (rect: ScreenRect) =>
		rect.left >= margin &&
		rect.right <= screenW - margin &&
		rect.top >= margin &&
		rect.bottom <= screenH - margin;

	for (const candidate of candidates) {
		const rect = screenRectCentered(candidate.x, candidate.y, input.labelSize);
		if (!fitsViewport(rect)) {
			continue;
		}
		if (input.avoid.some((forbidden) => rectsOverlap(rect, forbidden, 4))) {
			continue;
		}
		return {
			rect,
			at: {
				x: input.visible.x + candidate.x / scale,
				y: input.visible.y + candidate.y / scale,
			},
		};
	}
	return null;
}

export interface LabelStyle {
	fill: number;
	background: number;
	backgroundAlpha: number;
	/** 屏幕像素 */
	fontSize: number;
	bold?: boolean;
}

interface PooledLabel {
	box: Container;
	bg: Graphics;
	text: Text;
	signature: string;
	size: LabelSize;
}

/**
 * 屏幕恒定大小的文字标签池：标尺与模板预览的距离标签随缩放保持可读（容器反向缩放），
 * 每帧 `begin → place* → end`，复用显示对象避免反复生成文字纹理。
 */
export class LabelPool {
	private readonly labels: PooledLabel[] = [];
	private used = 0;

	constructor(
		private readonly parent: Container,
		private readonly fontFamily: string,
		private readonly textResolution: number,
	) {}

	begin(): void {
		this.used = 0;
	}

	place(
		content: string,
		at: MapPoint,
		viewScale: number,
		style: LabelStyle,
		/** 标签相对锚点向上偏移的屏幕像素 */
		lift = 14,
		placement?: LabelPlacement,
	): void {
		let label = this.labels[this.used];
		if (!label) {
			label = this.create();
			this.labels.push(label);
		}
		this.used += 1;
		const inverse = 1 / Math.max(viewScale, 1e-6);
		label.box.visible = true;
		label.box.scale.set(inverse);
		const signature = `${content}|${style.fill}|${style.background}|${style.backgroundAlpha}|${style.fontSize}|${style.bold === true}`;
		if (label.signature !== signature) {
			label.signature = signature;
			label.text.text = content;
			label.text.style.fontSize = style.fontSize;
			label.text.style.fontWeight = style.bold ? "700" : "500";
			label.text.style.fill = style.fill;
			const padX = style.fontSize * 0.6;
			const padY = style.fontSize * 0.3;
			const width = label.text.width + padX * 2;
			const height = label.text.height + padY * 2;
			label.size.width = width;
			label.size.height = height;
			label.bg
				.clear()
				.roundRect(-width / 2, -height / 2, width, height, height / 2)
				.fill({ color: style.background, alpha: style.backgroundAlpha });
		}
		const position = placement
			? placement({ width: label.size.width, height: label.size.height })
			: { x: at.x, y: at.y - lift * inverse };
		if (position === null) {
			this.used -= 1;
			label.box.visible = false;
			return;
		}
		label.box.position.set(position.x, position.y);
	}

	end(): void {
		for (let index = this.used; index < this.labels.length; index += 1) {
			(this.labels[index] as PooledLabel).box.visible = false;
		}
	}

	/** 有标签在显示 */
	get visibleCount(): number {
		return this.used;
	}

	private create(): PooledLabel {
		const box = new Container({ label: "measure-label" });
		box.eventMode = "none";
		const bg = new Graphics();
		const text = new Text({
			text: "",
			style: { fontFamily: this.fontFamily, fontWeight: "600", fill: 0xffffff },
		});
		text.resolution = this.textResolution;
		text.anchor.set(0.5);
		box.addChild(bg, text);
		this.parent.addChild(box);
		return { box, bg, text, signature: "", size: { width: 0, height: 0 } };
	}

	destroy(): void {
		for (const label of this.labels) {
			label.box.destroy({ children: true });
		}
		this.labels.length = 0;
		this.used = 0;
	}
}
