import type { MapPoint } from "@cogm/shared";
import {
	Container,
	Graphics,
	Sprite,
	Text,
	type Texture,
} from "pixi.js";
import type { MapColorResolver } from "../engine/colors";
import type { StatusIconAtlas } from "./status-icons";
import {
	DISPOSITION_COLOR,
	TONE_COLOR,
	canViewDisplayMode,
	formatElevation,
	nameplateText,
} from "./token-display";
import { tokenOrder, tokenPixelSize, type TokenDoc } from "./token-geometry";
import type { ResolvedBar, ResolvedStatus } from "./token-resources";
import type { TokenTextureCache } from "./token-textures";

/** 视图渲染所需的一切输入（由渲染器按文档、选择、人物状态等算出） */
export interface TokenViewState {
	doc: TokenDoc;
	gridSize: number;
	units: string;
	/** 实际显示位置（拖动中 / 等待服务端确认时来自覆盖，否则是文档值） */
	topLeft: MapPoint;
	isOwner: boolean;
	hovered: boolean;
	selected: boolean;
	targeted: boolean;
	/** 回合追踪器里的当前行动者 */
	activeTurn: boolean;
	/** 有其他人正在拖动这个 token（原位置变淡，旁边显示幽灵） */
	beingDragged: boolean;
	/** 已按 displayBars 可见性过滤 */
	bars: ResolvedBar[];
	statuses: ResolvedStatus[];
}

export interface TokenViewEnv {
	colors: MapColorResolver;
	textures: TokenTextureCache;
	icons: StatusIconAtlas;
	fontFamily: string;
	/** 文字栅格化倍率（相对 CSS 像素） */
	textResolution: number;
}

/** 状态图标一行最多显示几个，其余折叠为 +N */
const MAX_STATUS_ICONS = 5;

/**
 * 一个 token 的显示对象树：圆形（椭圆）头像 + 性情边框 + 选中 / 目标标记 + 资源条 + 状态行 +
 * 高度徽标 + 名牌。数据变化时只重绘对应部分（各部分有独立签名）。
 *
 * 所有子对象不响应 Pixi 事件（`eventMode = none`）：命中测试由选择工具按几何完成。
 */
export class TokenView {
	readonly root = new Container({ label: "token" });
	private readonly body = new Container({ label: "token-body" });
	private readonly placeholder = new Graphics();
	private readonly initial: Text;
	private readonly sprite = new Sprite();
	private readonly mask = new Graphics();
	private readonly ring = new Graphics();
	private readonly highlight = new Graphics();
	private readonly turnMark = new Graphics();
	private readonly targetMark = new Graphics();
	private readonly barsGraphics = new Graphics();
	private readonly statusRow = new Container({ label: "token-status" });
	private elevationBadge: { box: Container; bg: Graphics; text: Text } | null = null;
	private nameplate: { box: Container; bg: Graphics; text: Text } | null = null;

	private texture: Texture | null = null;
	private textureAsset: string | null = null;
	private releaseTexture: (() => void) | null = null;
	private signatures = new Map<string, string>();
	private colorVersion = 0;
	private last: TokenViewState | null = null;
	private destroyed = false;

	constructor(private readonly env: TokenViewEnv) {
		this.root.eventMode = "none";
		this.body.eventMode = "none";
		this.initial = new Text({
			text: "",
			style: { fontFamily: env.fontFamily, fontWeight: "700", fill: 0xffffff },
		});
		this.initial.anchor.set(0.5);
		this.initial.resolution = env.textResolution;
		this.sprite.anchor.set(0.5);
		this.sprite.visible = false;
		this.sprite.mask = this.mask;
		this.body.addChild(
			this.placeholder,
			this.initial,
			this.sprite,
			this.mask,
			this.ring,
		);
		this.root.addChild(
			this.turnMark,
			this.body,
			this.highlight,
			this.targetMark,
			this.barsGraphics,
			this.statusRow,
		);
	}

	/** 当前已加载的头像纹理（拖动幽灵共用） */
	get currentTexture(): Texture | null {
		return this.texture;
	}

	/** 任一语义颜色变化（明暗切换）后调用：下次 render 重绘所有着色部分 */
	invalidateColors(): void {
		this.colorVersion += 1;
	}

	render(state: TokenViewState): void {
		if (this.destroyed) {
			return;
		}
		this.last = state;
		const { doc, gridSize } = state;
		const size = tokenPixelSize(doc, gridSize);
		this.root.position.set(state.topLeft.x, state.topLeft.y);
		this.root.zIndex = tokenOrder(doc);
		this.body.position.set(size.width / 2, size.height / 2);
		this.body.rotation = (doc.rotation * Math.PI) / 180;
		this.root.alpha = doc.hidden ? 0.5 : state.beingDragged ? 0.55 : 1;

		this.syncTexture(doc.img);
		this.draw("body", `${size.width}|${size.height}|${doc.name}|${doc.disposition}|${doc.img ?? ""}|${this.texture ? 1 : 0}|${gridSize}|${this.colorVersion}`, () =>
			this.drawBody(state, size),
		);
		this.draw("highlight", `${size.width}|${size.height}|${state.selected}|${state.hovered}|${gridSize}|${this.colorVersion}`, () =>
			this.drawHighlight(state, size),
		);
		this.draw("turn", `${size.width}|${size.height}|${state.activeTurn}|${gridSize}|${this.colorVersion}`, () =>
			this.drawTurn(state, size),
		);
		this.draw("target", `${size.width}|${size.height}|${state.targeted}|${gridSize}|${this.colorVersion}`, () =>
			this.drawTarget(state, size),
		);
		this.draw("bars", `${size.width}|${size.height}|${gridSize}|${this.colorVersion}|${state.bars.map((bar) => `${bar.key}:${bar.current}/${bar.max}`).join(",")}`, () =>
			this.drawBars(state, size),
		);
		this.draw("status", `${size.width}|${gridSize}|${this.colorVersion}|${state.statuses.map((status) => `${status.id}${this.env.icons.isReady(status.icon) ? "+" : "-"}`).join(",")}`, () =>
			this.drawStatuses(state),
		);
		this.drawElevation(state, size);
		this.drawNameplate(state, size);
	}

	/** 签名未变则跳过重绘 */
	private draw(part: string, signature: string, paint: () => void): void {
		if (this.signatures.get(part) === signature) {
			return;
		}
		this.signatures.set(part, signature);
		paint();
	}

	// ---------- 头像 ----------

	private syncTexture(assetId: string | null): void {
		if (assetId === this.textureAsset) {
			return;
		}
		this.textureAsset = assetId;
		this.releaseTexture?.();
		this.releaseTexture = null;
		this.texture = null;
		this.sprite.visible = false;
		if (assetId === null) {
			return;
		}
		this.releaseTexture = this.env.textures.acquire(assetId, (texture) => {
			if (this.destroyed || this.textureAsset !== assetId) {
				return;
			}
			this.texture = texture;
			this.signatures.delete("body");
			if (this.last) {
				this.render(this.last);
			}
		});
	}

	private drawBody(state: TokenViewState, size: { width: number; height: number }): void {
		const { colors } = this.env;
		const { doc, gridSize } = state;
		const rx = size.width / 2;
		const ry = size.height / 2;
		const ringWidth = Math.max(3, gridSize * 0.05);
		const disposition = colors.get(DISPOSITION_COLOR[doc.disposition]);

		this.mask.clear().ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2).fill(0xffffff);

		const tone = colors.get("plate");
		this.placeholder
			.clear()
			.ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2)
			.fill({ color: tone.color, alpha: 1 });

		const label = nameplateText(doc.name);
		this.initial.text = label ? [...label][0] ?? "" : "";
		this.initial.style.fontSize = Math.max(12, Math.min(size.width, size.height) * 0.5);
		this.initial.style.fill = colors.get("plateText").color;
		this.initial.visible = this.texture === null;
		this.placeholder.visible = this.texture === null;

		if (this.texture) {
			const scale = Math.max(
				size.width / this.texture.width,
				size.height / this.texture.height,
			);
			this.sprite.texture = this.texture;
			this.sprite.scale.set(scale);
			this.sprite.visible = true;
		} else {
			this.sprite.visible = false;
		}

		this.ring
			.clear()
			.ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2)
			.stroke({ width: ringWidth, color: disposition.color, alpha: 1 });
	}

	// ---------- 选中 / 悬停 / 目标 ----------

	private drawHighlight(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const g = this.highlight.clear();
		if (!state.selected && !state.hovered) {
			return;
		}
		const { color } = this.env.colors.get("selection");
		const width = Math.max(2.5, state.gridSize * 0.035);
		const pad = width + 1;
		g.roundRect(
			-pad,
			-pad,
			size.width + pad * 2,
			size.height + pad * 2,
			Math.min(size.width, size.height) * 0.18,
		);
		if (state.selected) {
			g.fill({ color, alpha: 0.12 }).stroke({ width, color, alpha: 0.95 });
		} else {
			g.stroke({ width: width * 0.6, color, alpha: 0.55 });
		}
	}

	/**
	 * 当前行动者：token 外一圈醒目的光环（半透明底 + 实线环）和头顶的向下三角，
	 * 用地图专属 token `--color-map-active-turn`，与选中（框）、目标（四角括号）区分开。
	 */
	private drawTurn(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const g = this.turnMark.clear();
		if (!state.activeTurn) {
			return;
		}
		const { color } = this.env.colors.get("activeTurn");
		const width = Math.max(4, state.gridSize * 0.06);
		const gap = width * 1.4;
		const cx = size.width / 2;
		const cy = size.height / 2;
		const rx = size.width / 2 + gap;
		const ry = size.height / 2 + gap;
		g.ellipse(cx, cy, rx, ry)
			.fill({ color, alpha: 0.2 })
			.stroke({ width, color, alpha: 0.95 });
		const arm = Math.max(7, state.gridSize * 0.13);
		const tip = cy - ry - width * 0.5;
		g.poly([cx - arm, tip - arm * 1.1, cx + arm, tip - arm * 1.1, cx, tip]).fill({
			color,
			alpha: 1,
		});
	}

	/** FVTT 风格的目标标记：包围盒四角的向内括号 */
	private drawTarget(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const g = this.targetMark.clear();
		if (!state.targeted) {
			return;
		}
		const { color } = this.env.colors.get("target");
		const width = Math.max(3, state.gridSize * 0.055);
		const gap = width * 1.6;
		const arm = Math.min(size.width, size.height) * 0.3;
		const left = -gap;
		const top = -gap;
		const right = size.width + gap;
		const bottom = size.height + gap;
		g.moveTo(left, top + arm).lineTo(left, top).lineTo(left + arm, top);
		g.moveTo(right - arm, top).lineTo(right, top).lineTo(right, top + arm);
		g.moveTo(right, bottom - arm).lineTo(right, bottom).lineTo(right - arm, bottom);
		g.moveTo(left + arm, bottom).lineTo(left, bottom).lineTo(left, bottom - arm);
		g.stroke({ width, color, alpha: 1, join: "miter", cap: "square" });
	}

	// ---------- 资源条 ----------

	private drawBars(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const g = this.barsGraphics.clear();
		if (state.bars.length === 0) {
			return;
		}
		const { colors } = this.env;
		const track = colors.get("barTrack");
		const barHeight = Math.max(7, state.gridSize * 0.1);
		const gap = Math.max(2, barHeight * 0.3);
		const width = size.width * 0.84;
		const x = (size.width - width) / 2;
		const radius = barHeight / 2;
		state.bars.forEach((bar, index) => {
			const y = size.height - barHeight * (index + 1) - gap * index - barHeight * 0.6;
			g.roundRect(x, y, width, barHeight, radius).fill({
				color: track.color,
				alpha: 0.78,
			});
			if (bar.ratio > 0) {
				const tone = colors.get(TONE_COLOR[bar.tone]);
				g.roundRect(
					x + 1,
					y + 1,
					Math.max(barHeight - 2, (width - 2) * bar.ratio),
					barHeight - 2,
					radius,
				).fill({ color: tone.color, alpha: 1 });
			}
		});
	}

	// ---------- 状态图标 ----------

	private drawStatuses(state: TokenViewState): void {
		const row = this.statusRow;
		for (const child of row.removeChildren()) {
			child.destroy({ children: true });
		}
		const { statuses, gridSize } = state;
		if (statuses.length === 0) {
			return;
		}
		const { colors, icons } = this.env;
		const iconSize = Math.max(16, gridSize * 0.27);
		const visible = statuses.slice(0, MAX_STATUS_ICONS);
		const onTone = colors.get("onTone").color;
		visible.forEach((status, index) => {
			const cell = new Container();
			cell.position.set(index * (iconSize * 0.92), -iconSize * 0.62);
			const tone = colors.get(TONE_COLOR[status.tone]);
			const bg = new Graphics()
				.circle(iconSize / 2, iconSize / 2, iconSize / 2)
				.fill({ color: tone.color, alpha: 1 })
				.stroke({ width: Math.max(1, iconSize * 0.06), color: colors.get("barTrack").color, alpha: 0.9 });
			cell.addChild(bg);
			const texture = icons.get(status.icon);
			if (texture) {
				const glyph = new Sprite(texture);
				glyph.tint = onTone;
				glyph.width = glyph.height = iconSize * 0.64;
				glyph.position.set(iconSize * 0.18, iconSize * 0.18);
				cell.addChild(glyph);
			}
			row.addChild(cell);
		});
		const hidden = statuses.length - visible.length;
		if (hidden > 0) {
			const more = new Text({
				text: `+${hidden}`,
				style: {
					fontFamily: this.env.fontFamily,
					fontSize: iconSize * 0.6,
					fontWeight: "700",
					fill: colors.get("plateText").color,
				},
			});
			more.resolution = this.env.textResolution;
			more.position.set(visible.length * iconSize * 0.92 + 2, -iconSize * 0.62 + iconSize * 0.12);
			row.addChild(more);
		}
	}

	// ---------- 高度徽标与名牌 ----------

	private makePlate(): { box: Container; bg: Graphics; text: Text } {
		const box = new Container();
		const bg = new Graphics();
		const text = new Text({
			text: "",
			style: { fontFamily: this.env.fontFamily, fontWeight: "600", fill: 0xffffff },
		});
		text.resolution = this.env.textResolution;
		text.anchor.set(0.5);
		box.addChild(bg, text);
		this.root.addChild(box);
		return { box, bg, text };
	}

	private paintPlate(
		plate: { box: Container; bg: Graphics; text: Text },
		label: string,
		fontSize: number,
	): { width: number; height: number } {
		const { colors } = this.env;
		plate.text.text = label;
		plate.text.style.fontSize = fontSize;
		plate.text.style.fill = colors.get("plateText").color;
		const padX = fontSize * 0.55;
		const padY = fontSize * 0.28;
		const width = plate.text.width + padX * 2;
		const height = plate.text.height + padY * 2;
		plate.bg
			.clear()
			.roundRect(-width / 2, -height / 2, width, height, height / 2)
			.fill({ color: colors.get("plate").color, alpha: 0.88 });
		return { width, height };
	}

	private drawElevation(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const label = formatElevation(state.doc.elevation, state.units);
		if (label === null) {
			if (this.elevationBadge) {
				this.elevationBadge.box.visible = false;
			}
			return;
		}
		const badge = this.elevationBadge ?? this.makePlate();
		this.elevationBadge = badge;
		const fontSize = Math.max(11, state.gridSize * 0.17);
		this.draw("elevation", `${label}|${fontSize}|${size.width}|${this.colorVersion}`, () => {
			const plate = this.paintPlate(badge, label, fontSize);
			badge.box.position.set(size.width - plate.width * 0.35, plate.height * 0.1);
		});
		badge.box.visible = true;
	}

	private drawNameplate(
		state: TokenViewState,
		size: { width: number; height: number },
	): void {
		const label = nameplateText(state.doc.name);
		const show =
			label !== null &&
			canViewDisplayMode(state.doc.displayName, {
				isOwner: state.isOwner,
				hovered: state.hovered,
				selected: state.selected,
			});
		if (!show || label === null) {
			if (this.nameplate) {
				this.nameplate.box.visible = false;
			}
			return;
		}
		const plate = this.nameplate ?? this.makePlate();
		this.nameplate = plate;
		const fontSize = Math.max(13, Math.min(40, state.gridSize * 0.22));
		this.draw("nameplate", `${label}|${fontSize}|${size.width}|${size.height}|${this.colorVersion}`, () => {
			const painted = this.paintPlate(plate, label, fontSize);
			plate.box.position.set(size.width / 2, size.height + painted.height / 2 + 4);
		});
		plate.box.visible = true;
	}

	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;
		this.releaseTexture?.();
		this.releaseTexture = null;
		this.root.destroy({ children: true });
	}
}
