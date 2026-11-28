import type { MapPoint } from "@cogm/shared";
import { Container, Graphics, Text } from "pixi.js";
import type { MapColorResolver, ResolvedColor } from "../engine/colors";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import type { PingSettings } from "../scene-tools/settings";
import type { PingStyle, TempCursor, TempPing } from "../store/map-state";
import { PresenceController, type PingHub } from "./presence-controller";
import {
	activePings,
	cursorLabel,
	pingProgress,
	shouldPull,
	visibleCursors,
} from "./ping-model";

/** 光标箭头（以指尖为原点，屏幕像素） */
const ARROW = [0, 0, 0, 17, 4.2, 13.4, 7.2, 20, 10.2, 18.6, 7.4, 12.4, 12.6, 12.4];
/** 光标平滑：每帧向目标位置靠近的比例 */
const CURSOR_EASE = 0.45;

interface Env {
	colors: MapColorResolver;
	fontFamily: string;
	textResolution: number;
}

class CursorView {
	readonly root = new Container({ label: "cursor" });
	private readonly arrow = new Graphics();
	private readonly box = new Graphics();
	private readonly label: Text;
	private target: MapPoint = { x: 0, y: 0 };
	private shown = false;

	constructor(private readonly env: Env) {
		this.root.eventMode = "none";
		this.label = new Text({
			text: "",
			style: { fontFamily: env.fontFamily, fontSize: 12, fontWeight: "600" },
		});
		this.label.resolution = env.textResolution;
		this.label.position.set(14, 16);
		this.root.addChild(this.arrow, this.box, this.label);
	}

	render(cursor: TempCursor, scale: number): void {
		const { colors } = this.env;
		const tint = colors.resolveValue(cursor.color);
		const plate = colors.get("plate");
		const ink = colors.get("plateText");
		this.arrow
			.clear()
			.poly(ARROW, true)
			.fill({ color: tint.color })
			.stroke({ width: 1.25, color: plate.color, alpha: 0.95 });
		const text = cursorLabel(cursor.name);
		this.label.text = text;
		this.label.style.fill = ink.color;
		this.box
			.clear()
			.roundRect(
				12,
				14,
				this.label.width + 10,
				this.label.height + 4,
				6,
			)
			.fill({ color: plate.color, alpha: 0.9 })
			.stroke({ width: 1, color: tint.color, alpha: 0.9 });
		this.label.position.set(17, 16);
		this.root.scale.set(1 / Math.max(0.0001, scale));
		this.target = cursor.position;
		if (!this.shown) {
			this.root.position.set(cursor.position.x, cursor.position.y);
			this.shown = true;
		}
	}

	setScale(scale: number): void {
		this.root.scale.set(1 / Math.max(0.0001, scale));
	}

	/** 逐帧靠近目标；返回是否仍在移动 */
	advance(): boolean {
		const dx = this.target.x - this.root.x;
		const dy = this.target.y - this.root.y;
		if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) {
			this.root.position.set(this.target.x, this.target.y);
			return false;
		}
		this.root.position.set(this.root.x + dx * CURSOR_EASE, this.root.y + dy * CURSOR_EASE);
		return true;
	}

	destroy(): void {
		this.root.destroy({ children: true });
	}
}

class PingView {
	readonly root = new Container({ label: "ping" });
	private readonly shape = new Graphics();
	private readonly label: Text;

	constructor(
		private readonly env: Env,
		private readonly ping: TempPing,
	) {
		this.root.eventMode = "none";
		this.root.position.set(ping.position.x, ping.position.y);
		this.label = new Text({
			text: ping.name,
			style: { fontFamily: env.fontFamily, fontSize: 12, fontWeight: "600" },
		});
		this.label.anchor.set(0.5, 0);
		this.label.resolution = env.textResolution;
		this.label.visible = ping.name !== "";
		this.root.addChild(this.shape, this.label);
	}

	private tint(): ResolvedColor {
		return this.ping.style === "alert"
			? this.env.colors.get("toneDanger")
			: this.env.colors.resolveValue(this.ping.color);
	}

	/** 按进度（0..1）重画；`scale` 为当前地图缩放，保证圈的屏幕大小恒定 */
	update(progress: number, scale: number): void {
		const unit = 1 / Math.max(0.0001, scale);
		const tint = this.tint();
		const ink = this.env.colors.get("plateText");
		const g = this.shape;
		g.clear();
		const style: PingStyle = this.ping.style;
		const fade = (value: number) => Math.max(0, Math.min(1, value));
		const rings = style === "alert" ? 3 : 2;
		const reach = style === "alert" ? 84 : 64;
		for (let ring = 0; ring < rings; ring += 1) {
			const phase = style === "pull" ? 0 : ring * (style === "alert" ? 0.18 : 0.22);
			const local = fade((progress - phase) / (1 - phase * rings * 0.6));
			if (local <= 0 || local >= 1) {
				continue;
			}
			const radius = (style === "pull" ? 96 - local * 84 : 8 + local * reach) * unit;
			g.circle(0, 0, radius).stroke({
				width: (style === "alert" ? 4 : 3) * unit,
				color: tint.color,
				alpha: (style === "pull" ? local : 1 - local) * 0.95,
			});
		}
		const dotAlpha = fade(1 - progress * 1.1);
		if (style === "alert") {
			// 强调：实心圆底 + 感叹号
			g.circle(0, 0, 13 * unit).fill({ color: tint.color, alpha: dotAlpha });
			g.roundRect(-1.6 * unit, -7 * unit, 3.2 * unit, 8 * unit, 1.2 * unit).fill({
				color: ink.color,
				alpha: dotAlpha,
			});
			g.circle(0, 4.6 * unit, 1.9 * unit).fill({ color: ink.color, alpha: dotAlpha });
		} else {
			g.circle(0, 0, (style === "pull" ? 7 : 5) * unit).fill({
				color: tint.color,
				alpha: dotAlpha,
			});
		}
		if (style === "pull") {
			// 拉视角：十字准星
			for (const [x, y] of [
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
			] as const) {
				g.moveTo(x * 12 * unit, y * 12 * unit)
					.lineTo(x * 22 * unit, y * 22 * unit)
					.stroke({ width: 2.5 * unit, color: tint.color, alpha: dotAlpha });
			}
		}
		this.label.style.fill = ink.color;
		this.label.scale.set(unit);
		this.label.position.set(0, 20 * unit);
		this.label.alpha = fade(1 - progress * 1.2);
	}

	destroy(): void {
		this.root.destroy({ children: true });
	}
}

export interface PresenceRendererDeps {
	settings: PingSettings;
	hub: PingHub;
	ownHolderKey: () => string | null;
	shareCursors: () => boolean;
	now?: () => number;
}

/**
 * 光标与 ping 渲染器（`controls` 图层）：
 * - 他人的光标：箭头 + 名字，颜色是席位色，位置平滑跟随；
 * - ping：扩散的环（普通 / 强调 / GM 拉视角三种样式），本机的 ping 立即回显；
 * - GM 的「拉视角」ping 到达时，本机视图平移到该点。
 * 输入侧（长按 / Alt+点击发 ping、光标上报）在 `PresenceController`，随本渲染器挂载 / 销毁。
 */
export class PresenceRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private env!: Env;
	private controller: PresenceController | null = null;
	private readonly cursors = new Map<string, CursorView>();
	private readonly pings = new Map<string, PingView>();
	private readonly handledPulls = new Set<string>();
	private scale = 1;
	/** 动画循环占用引擎逐帧渲染的注销函数；为 null 表示没有在动画 */
	private stopFrames: (() => void) | null = null;

	constructor(private readonly deps: PresenceRendererDeps) {}

	private now(): number {
		return (this.deps.now ?? Date.now)();
	}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const { engine, store, bag, layer } = ctx;
		this.scale = engine.getView().scale;
		this.env = {
			colors: engine.colors,
			fontFamily: getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			textResolution: Math.min(4, engine.resolution * 2),
		};
		layer.sortableChildren = false;
		this.controller = new PresenceController({
			events: engine.events,
			temp: store.temp,
			isGm: () => store.permissions.isGm,
			settings: this.deps.settings,
			hub: this.deps.hub,
			ownHolderKey: this.deps.ownHolderKey,
			fallbackColor: "var(--color-map-selection)",
			shareCursors: this.deps.shareCursors,
			now: this.deps.now,
		});
		this.controller.start();
		bag.add(() => this.controller?.dispose());
		if (store.temp) {
			bag.add(store.temp.subscribe(() => this.sync()));
		}
		bag.add(this.deps.hub.subscribe(() => this.sync()));
		bag.add(engine.colors.onChange(() => this.sync()));
		// 离开场景：清掉所有临时显示
		bag.add(
			store.subscribe((change) => {
				if (change.type === "reset") {
					this.sync();
				}
			}),
		);
		bag.add(() => this.stopTicking());
		this.sync();
	}

	onViewChanged(view: MapViewInfo): void {
		this.scale = view.view.scale;
		for (const cursor of this.cursors.values()) {
			cursor.setScale(this.scale);
		}
		this.paintPings();
	}

	// ---------- 同步 ----------

	private sync(): void {
		const { store, engine } = this.ctx;
		// 本机 ping 回显（hub）与外部订阅来源，引擎看不到
		engine.invalidate();
		const now = this.now();
		const state = store.temp?.getState();

		// 光标
		const cursors = state
			? visibleCursors(state.cursors, now, this.deps.ownHolderKey())
			: [];
		const liveCursors = new Set(cursors.map((cursor) => cursor.holderKey));
		for (const [key, view] of this.cursors) {
			if (!liveCursors.has(key)) {
				view.destroy();
				this.cursors.delete(key);
			}
		}
		for (const cursor of cursors) {
			let view = this.cursors.get(cursor.holderKey);
			if (!view) {
				view = new CursorView(this.env);
				this.cursors.set(cursor.holderKey, view);
				this.ctx.layer.addChild(view.root);
			}
			view.render(cursor, this.scale);
		}

		// ping（他人的 + 本机回显）
		this.deps.hub.prune((ping) => pingProgress(ping, now) !== null);
		const remote = state ? activePings(state.pings, now) : [];
		for (const ping of remote) {
			if (shouldPull(ping, this.handledPulls, now)) {
				this.handledPulls.add(ping.id);
				engine.focusOn(ping.position, { animate: true });
			}
		}
		const all = [...remote, ...activePings([...this.deps.hub.list()], now)];
		const liveIds = new Set(all.map((ping) => ping.id));
		for (const [id, view] of this.pings) {
			if (!liveIds.has(id)) {
				view.destroy();
				this.pings.delete(id);
			}
		}
		for (const ping of all) {
			if (!this.pings.has(ping.id)) {
				const view = new PingView(this.env, ping);
				this.pings.set(ping.id, view);
				this.ctx.layer.addChild(view.root);
			}
		}
		this.paintPings();
		if (this.pings.size > 0 || this.cursors.size > 0) {
			this.startTicking();
		}
	}

	private paintPings(): void {
		const now = this.now();
		const pings = new Map(
			[
				...(this.ctx.store.temp?.getState().pings ?? []),
				...this.deps.hub.list(),
			].map((ping) => [ping.id, ping]),
		);
		for (const [id, view] of this.pings) {
			const ping = pings.get(id);
			const progress = ping ? pingProgress(ping, now) : null;
			if (progress === null) {
				view.destroy();
				this.pings.delete(id);
			} else {
				view.update(progress, this.scale);
			}
		}
	}

	// ---------- 动画循环 ----------

	private readonly tick = (): void => {
		let moving = false;
		for (const cursor of this.cursors.values()) {
			moving = cursor.advance() || moving;
		}
		this.paintPings();
		if (this.pings.size === 0 && !moving) {
			// 只剩静止的光标：等下一次临时通道更新再唤醒
			this.stopTicking();
		}
	};

	private startTicking(): void {
		this.stopFrames ??= this.ctx.engine.addFrameListener(this.tick);
	}

	private stopTicking(): void {
		this.stopFrames?.();
		this.stopFrames = null;
	}

	destroy(): void {
		this.stopTicking();
		for (const view of this.cursors.values()) {
			view.destroy();
		}
		for (const view of this.pings.values()) {
			view.destroy();
		}
		this.cursors.clear();
		this.pings.clear();
	}
}
