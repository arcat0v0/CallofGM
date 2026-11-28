import type { SceneDoc } from "@cogm/shared";
import { Container, Graphics, Sprite, type Texture, type Ticker } from "pixi.js";
import { DocLayerRenderer } from "../engine/renderers/doc-layer-renderer";
import type { MapRenderContext } from "../engine/layers";
import type { LocalOverrides } from "../scene-tools/overrides";
import type { TileSettings } from "../scene-tools/settings";
import { TokenTextureCache } from "../tokens/token-textures";
import {
	approachAlpha,
	isRoofTile,
	ownedTokenCenters,
	type RoofContext,
	roofTargetAlpha,
} from "./roof";
import type { TileBox } from "./tile-geometry";

/** GM 看到的隐藏贴图：半透明，提示玩家看不到 */
const HIDDEN_FACTOR = 0.5;

/** 贴图在 `tilesOverhead` 里要压在前景（zIndex 0）之上 */
const OVERHEAD_Z_BASE = 1001;

function zIndexOf(doc: SceneDoc<"tiles">): number {
	// z 为主，同层按文档 sort 稳定叠放（sort 远小于 1e6）
	return (doc.layer === "overhead" ? OVERHEAD_Z_BASE : 0) + doc.z + doc.sort / 1_000_000;
}

/** 一张贴图的显示对象：图片 Sprite（加载前是占位框），绕中心旋转，透明度逐帧趋近目标 */
export class TileView {
	readonly root = new Container({ label: "tile" });
	private readonly placeholder = new Graphics();
	private readonly sprite = new Sprite();
	private releaseTexture: (() => void) | null = null;
	private textureAsset: string | null = null;
	private current = 1;
	private target = 1;
	private hiddenForGm = false;
	private destroyed = false;

	constructor(
		private readonly textures: TokenTextureCache,
		/** 图片加载前的占位框颜色（主题色） */
		private readonly placeholderColor: number,
	) {
		this.root.eventMode = "none";
		this.sprite.anchor.set(0.5);
		this.sprite.visible = false;
		this.root.addChild(this.placeholder, this.sprite);
	}

	get alpha(): number {
		return this.current;
	}

	get targetAlpha(): number {
		return this.target;
	}

	get isFading(): boolean {
		return this.current !== this.target;
	}

	/** 设置目标透明度；`snap` 为 true 时立即到位（首次创建不做淡入） */
	setTarget(target: number, hiddenForGm: boolean, snap = false): void {
		this.target = target;
		this.hiddenForGm = hiddenForGm;
		if (snap) {
			this.current = target;
		}
		this.applyAlpha();
	}

	/** 逐帧推进淡入淡出；返回是否仍在变化 */
	advance(elapsedMs: number): boolean {
		if (this.current !== this.target) {
			this.current = approachAlpha(this.current, this.target, elapsedMs);
			this.applyAlpha();
		}
		return this.current !== this.target;
	}

	private applyAlpha(): void {
		this.root.alpha = this.current * (this.hiddenForGm ? HIDDEN_FACTOR : 1);
	}

	render(doc: SceneDoc<"tiles">, box: TileBox): void {
		this.root.zIndex = zIndexOf(doc);
		this.root.position.set(box.x + box.width / 2, box.y + box.height / 2);
		this.root.rotation = (box.rotation * Math.PI) / 180;
		this.sprite.width = box.width;
		this.sprite.height = box.height;
		this.placeholder
			.clear()
			.rect(-box.width / 2, -box.height / 2, box.width, box.height)
			.fill({ color: this.placeholderColor, alpha: 0.18 });
		this.bindTexture(doc.img);
	}

	private bindTexture(assetId: string): void {
		if (assetId === this.textureAsset) {
			return;
		}
		this.releaseTexture?.();
		this.textureAsset = assetId;
		this.sprite.visible = false;
		this.placeholder.visible = true;
		this.releaseTexture = this.textures.acquire(assetId, (texture: Texture | null) => {
			if (this.destroyed || this.textureAsset !== assetId) {
				return;
			}
			if (texture) {
				const { width, height } = this.sprite;
				this.sprite.texture = texture;
				// 换纹理会重置尺寸：重新套用盒子大小
				this.sprite.width = width;
				this.sprite.height = height;
				this.sprite.visible = true;
				this.placeholder.visible = false;
			}
		});
	}

	destroy(): void {
		this.destroyed = true;
		this.releaseTexture?.();
		this.releaseTexture = null;
		this.root.destroy({ children: true });
	}
}

export interface TileRendererDeps {
	settings: TileSettings;
	/** 拖动 / 等待确认的盒子覆盖，与贴图工具共享 */
	overrides: LocalOverrides<TileBox>;
}

/**
 * 贴图渲染器：below 贴图在 `tilesBelow`，overhead 贴图在 `tilesOverhead`（前景之上）。
 * 同一个渲染器处理两层，贴图改层时在两个容器间搬运，不重建纹理。
 * 屋顶（overhead + roof）按玩家拥有的 token 位置淡出 / GM 开关决定透明度，变化用线性淡入淡出。
 */
export class TileLayerRenderer extends DocLayerRenderer<"tiles", TileView> {
	protected readonly collection = "tiles" as const;

	private readonly textures = new TokenTextureCache("preview", () =>
		this.ctx?.engine.invalidate(),
	);
	private ownedCenters: ReturnType<typeof ownedTokenCenters> = [];
	private gridSize = 100;
	/** 淡入淡出占用引擎逐帧渲染的注销函数；为 null 表示没有在淡入淡出 */
	private stopFrames: (() => void) | null = null;

	constructor(private readonly deps: TileRendererDeps) {
		super();
	}

	override mount(ctx: MapRenderContext): void {
		const { engine, store, bag } = ctx;
		// 基类 mount 会立刻创建视图，创建时就要用到自己拥有的 token 位置：先把上下文挂好
		this.ctx = ctx;
		this.gridSize = engine.config.grid.size;
		this.recomputeOwned();
		super.mount(ctx);
		bag.add(
			store.subscribe((change) => {
				if (
					change.type === "access" ||
					change.type === "reset" ||
					(change.type === "docs" && change.collection === "tokens")
				) {
					this.recomputeOwned();
					this.retargetAll(false);
				}
			}),
		);
		bag.add(this.deps.settings.subscribe(() => this.retargetAll(false)));
		bag.add(engine.events.on("vision", () => {
			this.recomputeOwned();
			this.retargetAll(false);
		}));
		bag.add(
			this.deps.overrides.subscribe((id) => {
				const view = this.views.get(id);
				const doc = this.ctx.store.getDoc("tiles", id);
				if (view && doc) {
					view.render(doc, this.deps.overrides.get(id) ?? doc);
					// 覆盖会改变屋顶范围
					this.retarget(view, doc, false);
				}
			}),
		);
		bag.add(() => this.stopTicking());
	}

	override onConfigChanged(config: { grid: { size: number } }): void {
		if (config.grid.size !== this.gridSize) {
			this.gridSize = config.grid.size;
			this.recomputeOwned();
			this.retargetAll(false);
		}
	}

	private roofContext(): RoofContext {
		const { engine, store } = this.ctx;
		return {
			isGm: store.permissions.isGm && (!engine.config.tokenVision || engine.getVisionPerspective() === null),
			gmView: this.deps.settings.roofView,
			ownedCenters: this.ownedCenters,
			isVisible: (point) => engine.canSeeWorld(point),
		};
	}

	private recomputeOwned(): void {
		const { engine, store } = this.ctx;
		const permissions = store.permissions;
		const viewAs = engine.config.tokenVision && permissions.isGm ? engine.getVisionPerspective() : null;
		this.ownedCenters = ownedTokenCenters(
			store.getDocs("tokens"),
			(token) => viewAs ? token.id === viewAs : permissions.ownsToken(token as SceneDoc<"tokens">),
			this.gridSize,
		);
	}

	private containerFor(doc: SceneDoc<"tiles">): Container {
		return this.ctx.engine.layer(doc.layer === "overhead" ? "tilesOverhead" : "tilesBelow");
	}

	private retarget(view: TileView, doc: SceneDoc<"tiles">, snap: boolean): void {
		// 屋顶开关来自设置订阅、范围来自 token 与拖动覆盖，引擎不一定看得到
		this.ctx.engine.invalidate();
		const box = this.deps.overrides.get(doc.id) ?? doc;
		// 屋顶范围按当前显示的盒子判定（拖动时同步变化）
		const target = roofTargetAlpha({ ...doc, ...box }, this.roofContext());
		view.setTarget(target, doc.hidden && this.ctx.store.permissions.isGm, snap);
		if (view.isFading) {
			this.startTicking();
		}
	}

	private retargetAll(snap: boolean): void {
		for (const [id, view] of this.views) {
			const doc = this.ctx.store.getDoc("tiles", id);
			if (doc) {
				this.retarget(view, doc, snap);
			}
		}
	}

	protected createView(doc: SceneDoc<"tiles">): TileView {
		const view = new TileView(
			this.textures,
			this.ctx.engine.colors.resolveVar("--color-md-outline").color,
		);
		this.containerFor(doc).addChild(view.root);
		view.render(doc, this.deps.overrides.get(doc.id) ?? doc);
		this.retarget(view, doc, true);
		return view;
	}

	protected updateView(view: TileView, doc: SceneDoc<"tiles">): void {
		this.deps.overrides.resolveIfReached(doc.id, doc);
		const container = this.containerFor(doc);
		if (view.root.parent !== container) {
			container.addChild(view.root);
		}
		view.render(doc, this.deps.overrides.get(doc.id) ?? doc);
		this.retarget(view, doc, false);
	}

	protected destroyView(view: TileView): void {
		view.destroy();
	}

	// ---------- 淡入淡出 ----------

	private readonly tick = (ticker: Ticker): void => {
		let fading = false;
		for (const view of this.views.values()) {
			fading = view.advance(ticker.deltaMS) || fading;
		}
		if (!fading) {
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

	override destroy(): void {
		this.stopTicking();
		super.destroy();
		this.textures.destroy();
	}
}

export { isRoofTile };
