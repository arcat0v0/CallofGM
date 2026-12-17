import { Container, Graphics, Text } from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import { cursorLabel } from "../presence/ping-model";
import {
	hasRemoteSharedTargets,
	resolveVisibleSharedTargets,
	SharedTargetController,
	type SharedTargetSettings,
	subscribeSharedTargetsTemp,
	type VisibleTokenRemoteTargets,
} from "./shared-targets";
import { tokenPixelSize } from "./token-geometry";
import { visibleTokens } from "./visible-tokens";

const MAX_PILLS_PER_TOKEN = 4;

export interface SharedTargetRendererDeps {
	settings: SharedTargetSettings;
	ownHolderKey: () => string | null;
	now?: () => number;
}

/**
 * 队友共享目标图层渲染器（挂载在 `tokens` 图层顶层）：
 * - 同时承接 `SharedTargetController` 的发送同步生命周期；
 * - 为每个可见的被共享目标棋子绘制区分用户的彩色角标与紧凑姓名胶囊，
 *   不修改 `engine.getTargets()`，且受 `tokens` 图层开关、视野遮罩与迷雾共同约束。
 */
export class SharedTargetLayerRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly root = new Container({ label: "shared-targets" });
	private controller: SharedTargetController | null = null;
	private fontFamily = "sans-serif";
	private textResolution = 2;
	private scale = 1;
	private themeVersion = 0;
	private lastRenderSignature = "";
	private scheduled = false;
	private destroyed = false;

	constructor(private readonly deps: SharedTargetRendererDeps) {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const { engine, store, bag, layer } = ctx;
		if (store.kind !== "session" || !store.temp) {
			return;
		}
		this.scale = engine.getView().scale;
		this.fontFamily = getComputedStyle(engine.canvas).fontFamily || "sans-serif";
		this.textResolution = Math.min(4, engine.resolution * 2);
		this.root.eventMode = "none";
		this.root.interactiveChildren = false;
		this.root.zIndex = 1_000_000;
		layer.addChild(this.root);

		this.controller = new SharedTargetController({
			engine,
			store,
			settings: this.deps.settings,
		});
		this.controller.start();
		bag.add(() => this.controller?.dispose());

		bag.add(subscribeSharedTargetsTemp(store.temp, () => this.schedule()));
		bag.add(this.deps.settings.subscribe(() => this.schedule()));
		bag.add(engine.events.on("vision", () => this.scheduleIfRelevant()));
		bag.add(engine.events.on("layers", () => this.scheduleIfRelevant()));
		bag.add(engine.events.on("targets", () => this.scheduleIfRelevant()));
		bag.add(
			engine.colors.onChange(() => {
				this.themeVersion += 1;
				this.scheduleIfRelevant();
			}),
		);
		bag.add(
			store.subscribe((change) => {
				if (
					change.type === "reset" ||
					change.type === "access" ||
					change.type === "config" ||
					(change.type === "docs" &&
						(change.collection === "tokens" ||
							change.collection === "fogReveals"))
				) {
					this.scheduleIfRelevant();
				}
			}),
		);
		this.schedule();
	}

	onConfigChanged(): void {
		this.scheduleIfRelevant();
	}

	onViewChanged(view: MapViewInfo): void {
		if (view.view.scale === this.scale) {
			return;
		}
		this.scale = view.view.scale;
		this.scheduleIfRelevant();
	}

	private scheduleIfRelevant(): void {
		if (!this.ctx || this.destroyed) {
			return;
		}
		if (this.root.children.length > 0) {
			this.schedule();
			return;
		}
		if (!this.deps.settings.showRemote) {
			return;
		}
		const temp = this.ctx.store.temp?.getState();
		if (
			!temp ||
			!hasRemoteSharedTargets(
				temp.sharedTargets,
				this.deps.ownHolderKey(),
				(this.deps.now ?? Date.now)(),
			)
		) {
			return;
		}
		this.schedule();
	}

	private schedule(): void {
		if (this.scheduled || this.destroyed || !this.ctx) {
			return;
		}
		this.scheduled = true;
		this.ctx.engine.nextFrame(() => {
			this.scheduled = false;
			if (!this.destroyed) {
				this.redraw();
			}
		});
	}

	private clearVisuals(): void {
		const hadVisuals = this.root.children.length > 0;
		this.lastRenderSignature = "";
		if (!hadVisuals) {
			return;
		}
		for (const child of this.root.removeChildren()) {
			child.destroy({ children: true });
		}
		this.ctx.engine.invalidate();
	}

	private redraw(): void {
		const { engine, store } = this.ctx;
		const temp = store.temp?.getState();
		const showRemote = this.deps.settings.showRemote;
		const ownHolderKey = this.deps.ownHolderKey();
		const now = (this.deps.now ?? Date.now)();
		if (
			!temp ||
			!showRemote ||
			!hasRemoteSharedTargets(temp.sharedTargets, ownHolderKey, now)
		) {
			this.clearVisuals();
			return;
		}
		const grouped = resolveVisibleSharedTargets({
			showRemote,
			ownHolderKey,
			sharedTargets: temp.sharedTargets,
			visibleTokenList: visibleTokens(engine, store),
			now,
		});
		if (grouped.length === 0) {
			this.clearVisuals();
			return;
		}
		const ownTargets = new Set(engine.getTargets());
		const gridSize = engine.config.grid.size;
		const signature = buildRenderSignature(
			grouped,
			ownTargets,
			gridSize,
			this.scale,
			this.themeVersion,
		);
		if (signature === this.lastRenderSignature) {
			return;
		}
		this.lastRenderSignature = signature;
		for (const child of this.root.removeChildren()) {
			child.destroy({ children: true });
		}
		const unit = 1 / Math.max(0.0001, this.scale);
		for (const item of grouped) {
			this.paintTokenTargets(item, ownTargets.has(item.tokenId), gridSize, unit);
		}
		engine.invalidate();
	}

	private paintTokenTargets(
		item: VisibleTokenRemoteTargets,
		alsoOwnTarget: boolean,
		gridSize: number,
		unit: number,
	): void {
		const { engine } = this.ctx;
		const { token, peers } = item;
		const size = tokenPixelSize(token, gridSize);
		const group = new Container({ label: `shared-target:${token.id}` });
		group.position.set(token.x, token.y);

		// 外圈彩色四角标：若本机也指定了该目标则向外错开，避免遮挡本机目标括号
		const strokeWidth = Math.max(2.5, gridSize * 0.042);
		const baseGap = strokeWidth * (alsoOwnTarget ? 3.2 : 1.7);
		const arm = Math.min(size.width, size.height) * 0.22;
		const corners = new Graphics();
		peers.slice(0, MAX_PILLS_PER_TOKEN).forEach((peer, index) => {
			const tint = engine.colors.resolveValue(peer.color);
			const gap = baseGap + index * (strokeWidth + 2);
			const left = -gap;
			const top = -gap;
			const right = size.width + gap;
			const bottom = size.height + gap;
			corners
				.moveTo(left, top + arm)
				.lineTo(left, top)
				.lineTo(left + arm, top)
				.moveTo(right - arm, top)
				.lineTo(right, top)
				.lineTo(right, top + arm)
				.moveTo(right, bottom - arm)
				.lineTo(right, bottom)
				.lineTo(right - arm, bottom)
				.moveTo(left + arm, bottom)
				.lineTo(left, bottom)
				.lineTo(left, bottom - arm)
				.stroke({
					width: strokeWidth,
					color: tint.color,
					alpha: 0.92,
					join: "miter",
					cap: "square",
				});
		});
		group.addChild(corners);

		// 顶部用户胶囊行（屏幕像素恒定尺寸），清楚区分不同用户颜色与名称
		const plate = engine.colors.get("plate");
		const ink = engine.colors.get("plateText");
		const row = new Container();
		row.scale.set(unit);
		const visiblePeers = peers.slice(0, MAX_PILLS_PER_TOKEN);
		const overflow = peers.length - visiblePeers.length;
		let cursorX = 0;
		const gapX = 4;

		for (const peer of visiblePeers) {
			const tint = engine.colors.resolveValue(peer.color);
			const labelText = cursorLabel(peer.name) || "?";
			const text = new Text({
				text: labelText,
				style: {
					fontFamily: this.fontFamily,
					fontSize: 11,
					fontWeight: "600",
					fill: ink.color,
				},
			});
			text.resolution = this.textResolution;
			const pillHeight = Math.max(18, text.height + 4);
			const pillWidth = 14 + text.width + 8;
			const pill = new Container({ x: cursorX, y: 0 });
			const bg = new Graphics()
				.roundRect(0, 0, pillWidth, pillHeight, pillHeight / 2)
				.fill({ color: plate.color, alpha: 0.92 })
				.stroke({ width: 1.5, color: tint.color, alpha: 0.95 })
				.circle(8, pillHeight / 2, 3.5)
				.fill({ color: tint.color, alpha: 1 });
			text.position.set(14, (pillHeight - text.height) / 2);
			pill.addChild(bg, text);
			row.addChild(pill);
			cursorX += pillWidth + gapX;
		}

		if (overflow > 0) {
			const more = new Text({
				text: `+${overflow}`,
				style: {
					fontFamily: this.fontFamily,
					fontSize: 11,
					fontWeight: "700",
					fill: ink.color,
				},
			});
			more.resolution = this.textResolution;
			const pillHeight = Math.max(18, more.height + 4);
			const pillWidth = more.width + 10;
			const pill = new Container({ x: cursorX, y: 0 });
			const bg = new Graphics()
				.roundRect(0, 0, pillWidth, pillHeight, pillHeight / 2)
				.fill({ color: plate.color, alpha: 0.92 });
			more.position.set(5, (pillHeight - more.height) / 2);
			pill.addChild(bg, more);
			row.addChild(pill);
			cursorX += pillWidth + gapX;
		}

		const totalWidth = Math.max(0, cursorX - gapX);
		row.position.set(
			size.width / 2 - (totalWidth * unit) / 2,
			-baseGap - 22 * unit,
		);
		group.addChild(row);
		this.root.addChild(group);
	}

	destroy(): void {
		this.destroyed = true;
		this.lastRenderSignature = "";
		this.controller?.dispose();
		this.controller = null;
		this.root.destroy({ children: true });
	}
}

function buildRenderSignature(
	grouped: readonly VisibleTokenRemoteTargets[],
	ownTargets: ReadonlySet<string>,
	gridSize: number,
	scale: number,
	themeVersion: number,
): string {
	const parts: string[] = [`${gridSize}|${scale}|${themeVersion}`];
	for (const { tokenId, token, peers } of grouped) {
		const peerSig = peers
			.map((peer) => `${peer.holderKey}:${peer.name}:${peer.color}`)
			.join(",");
		parts.push(
			`${tokenId}@${token.x},${token.y},${token.width},${token.height},${ownTargets.has(tokenId) ? 1 : 0}=${peerSig}`,
		);
	}
	return parts.join(";");
}
