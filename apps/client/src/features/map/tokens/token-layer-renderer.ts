import type { MapConfig, MapGrid, SceneDoc } from "@cogm/shared";
import type { TokenRule } from "./token-resources";
import { resolveTokenBars, resolveTokenStatuses } from "./token-resources";
import type { MapRenderContext } from "../engine/layers";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import { DocLayerRenderer } from "../engine/renderers/doc-layer-renderer";
import type { SceneDocPermissions } from "../store/scene-doc-store";
import type { TokenCharacterSource } from "./character-source";
import { GhostView } from "./ghost-view";
import { StatusIconAtlas } from "./status-icons";
import { canViewDisplayMode } from "./token-display";
import { tokenPixelSize } from "./token-geometry";
import type { TokenInteraction } from "./token-interaction";
import { TokenTextureCache } from "./token-textures";
import type { TurnHighlight } from "../turn/turn-highlight";
import { TokenView, type TokenViewEnv, type TokenViewState } from "./token-view";

export interface TokenRendererDeps {
	interaction: TokenInteraction;
	/** 人物状态来源；模组编辑器没有人物时为 null */
	characters: TokenCharacterSource | null;
	/** 按规则 id 取地图规则钩子（通用代码不认识具体规则） */
	getRule: (ruleId: string) => TokenRule | null;
	/** 没有关联人物的 token 使用的规则（通常是本团规则）；没有则其状态标记不显示 */
	getSessionRule: () => TokenRule | null;
	/** 回合追踪器里当前行动者的高亮集合；模组编辑器没有回合追踪时不传 */
	turnHighlight?: TurnHighlight;
}

/** 一次刷新批次里共用的、与单个 token 无关的输入 */
interface RefreshContext {
	permissions: SceneDocPermissions;
	selected: ReadonlySet<string>;
	targeted: ReadonlySet<string>;
	hovered: string | null;
	dragged: ReadonlySet<string>;
}

/**
 * token 图层渲染器：每个 token 文档一个 `TokenView`。
 * 输入变化来源：文档（基类订阅）、选择 / 目标 / 悬停（引擎事件）、拖动覆盖（`TokenInteraction`）、
 * 人物状态（资源条与状态图标）、席位权限（名牌可见性）、颜色（明暗切换）、他人的拖动预览（幽灵）。
 */
export class TokenLayerRenderer extends DocLayerRenderer<"tokens", TokenView> {
	protected readonly collection = "tokens" as const;

	private readonly textures = new TokenTextureCache("thumb", () =>
		this.ctx?.engine.invalidate(),
	);
	private readonly icons = new StatusIconAtlas(() => this.refreshAll());
	private readonly ghosts = new Map<string, GhostView>();
	private grid!: MapGrid;
	private units = "";
	private env!: TokenViewEnv;
	private selected: ReadonlySet<string> = new Set();
	private targeted: ReadonlySet<string> = new Set();
	private hovered: string | null = null;
	private activeTurn: ReadonlySet<string> = new Set();

	constructor(private readonly deps: TokenRendererDeps) {
		super();
	}

	override mount(ctx: MapRenderContext): void {
		const { engine, store, bag } = ctx;
		this.grid = gridFromConfig(engine.config.grid);
		this.units = engine.config.grid.units;
		this.selected = new Set(engine.getSelection());
		this.targeted = new Set(engine.getTargets());
		this.hovered = engine.getHover();
		this.activeTurn = this.deps.turnHighlight?.ids ?? this.activeTurn;
		this.env = {
			colors: engine.colors,
			textures: this.textures,
			icons: this.icons,
			fontFamily: getComputedStyle(engine.canvas).fontFamily || "sans-serif",
			textResolution: Math.min(4, engine.resolution * 2),
		};
		super.mount(ctx);
		bag.add(engine.events.on("vision", () => {
			for (const [id, view] of this.views) view.root.visible = !engine.isTokenConcealed(id);
		}));

		bag.add(
			engine.events.on("selection", ({ ids }) => {
				const next = new Set(ids);
				const changed = symmetricDifference(this.selected, next);
				// 先更新状态再重绘：重绘读取的是 this.selected
				this.selected = next;
				this.refreshIds(changed);
			}),
		);
		bag.add(
			engine.events.on("targets", ({ ids }) => {
				const next = new Set(ids);
				const changed = symmetricDifference(this.targeted, next);
				this.targeted = next;
				this.refreshIds(changed);
			}),
		);
		bag.add(
			engine.events.on("hover", ({ id }) => {
				const previous = this.hovered;
				this.hovered = id;
				this.refreshIds([previous, id]);
			}),
		);
		bag.add(
			this.deps.interaction.subscribe((ids) => this.refreshIds(ids)),
		);
		const highlight = this.deps.turnHighlight;
		if (highlight) {
			bag.add(
				highlight.subscribe(() => {
					const next = highlight.ids;
					const changed = symmetricDifference(this.activeTurn, next);
					this.activeTurn = next;
					this.refreshIds(changed);
				}),
			);
		}
		bag.add(this.deps.characters?.subscribe(() => this.refreshAll()) ?? (() => undefined));
		bag.add(
			store.subscribe((change) => {
				// 席位 / 认领变化会改变「谁是所有者」，影响名牌可见性
				if (change.type === "access") {
					this.refreshAll();
				}
			}),
		);
		bag.add(
			engine.colors.onChange(() => {
				for (const view of this.views.values()) {
					view.invalidateColors();
				}
				this.refreshAll();
			}),
		);
		if (store.temp) {
			bag.add(store.temp.subscribe(() => this.syncGhosts()));
			this.syncGhosts();
		}
	}

	// ---------- 文档 → 视图 ----------

	protected createView(doc: SceneDoc<"tokens">): TokenView {
		const view = new TokenView(this.env);
		this.ctx.layer.addChild(view.root);
		view.render(this.stateFor(doc, this.refreshContext()));
		return view;
	}

	protected updateView(view: TokenView, doc: SceneDoc<"tokens">): void {
		this.deps.interaction.resolveIfReached(doc.id, { x: doc.x, y: doc.y });
		view.render(this.stateFor(doc, this.refreshContext()));
	}

	protected destroyView(view: TokenView): void {
		view.destroy();
	}

	override onConfigChanged(config: MapConfig, previous: MapConfig | null): void {
		if (previous && sameGrid(config, previous)) {
			return;
		}
		this.grid = gridFromConfig(config.grid);
		this.units = config.grid.units;
		this.refreshAll();
	}

	private refreshContext(): RefreshContext {
		return {
			permissions: this.ctx.store.permissions,
			selected: this.selected,
			targeted: this.targeted,
			hovered: this.hovered,
			dragged: new Set(this.ghosts.keys()),
		};
	}

	private stateFor(doc: SceneDoc<"tokens">, ref: RefreshContext): TokenViewState {
		const isOwner = ref.permissions.ownsToken(doc);
		const hovered = ref.hovered === doc.id;
		const selected = ref.selected.has(doc.id);
		const character =
			doc.characterId !== null
				? this.deps.characters?.get(doc.characterId)
				: undefined;
		const rule = character
			? this.deps.getRule(character.ruleId)
			: this.deps.getSessionRule();
		const showBars = canViewDisplayMode(doc.displayBars, {
			isOwner,
			hovered,
			selected,
		});
		const override = this.deps.interaction.get(doc.id);
		return {
			doc,
			gridSize: this.grid.size,
			units: this.units,
			topLeft: override ?? { x: doc.x, y: doc.y },
			isOwner,
			hovered,
			selected,
			targeted: ref.targeted.has(doc.id),
			activeTurn: this.activeTurn.has(doc.id),
			beingDragged: ref.dragged.has(doc.id),
			bars: showBars
				? resolveTokenBars(rule, character?.state, doc.bars)
				: [],
			statuses: resolveTokenStatuses(rule, character?.state, doc.statusIds),
		};
	}

	private refreshAll(): void {
		this.refreshIds([...this.views.keys()]);
	}

	private refreshIds(ids: Iterable<string | null>): void {
		// 来源包括定时器（拖动覆盖到位）、人物状态与回合追踪的外部订阅，引擎看不到这些变化
		this.ctx.engine.invalidate();
		const ref = this.refreshContext();
		for (const id of ids) {
			if (id === null) {
				continue;
			}
			const view = this.views.get(id);
			const doc = this.ctx.store.getDoc("tokens", id);
			if (view && doc) {
				view.render(this.stateFor(doc, ref));
			}
		}
	}

	// ---------- 他人的拖动预览 ----------

	private syncGhosts(): void {
		const { store, engine } = this.ctx;
		engine.invalidate();
		const previews = store.temp?.getState().dragPreviews ?? {};
		const before = new Set(this.ghosts.keys());
		const live = new Set<string>();
		for (const preview of Object.values(previews)) {
			const view = this.views.get(preview.tokenId);
			const doc = store.getDoc("tokens", preview.tokenId);
			if (!view || !doc) {
				continue;
			}
			live.add(preview.tokenId);
			let ghost = this.ghosts.get(preview.tokenId);
			if (!ghost) {
				ghost = new GhostView(this.env.fontFamily, this.env.textResolution);
				this.ghosts.set(preview.tokenId, ghost);
				this.ctx.layer.addChild(ghost.root);
			}
			ghost.render({
				topLeft: preview.position,
				size: tokenPixelSize(doc, this.grid.size),
				rotation: doc.rotation,
				texture: view.currentTexture,
				color: engine.colors.resolveValue(preview.color),
				label: preview.name,
				gridSize: this.grid.size,
			});
		}
		for (const id of before) {
			if (!live.has(id)) {
				this.ghosts.get(id)?.destroy();
				this.ghosts.delete(id);
			}
		}
		// 原位置的 token 在被他人拖动期间变淡
		this.refreshIds(symmetricDifference(before, new Set(this.ghosts.keys())));
	}

	override destroy(): void {
		super.destroy();
		for (const ghost of this.ghosts.values()) {
			ghost.destroy();
		}
		this.ghosts.clear();
		this.icons.destroy();
		this.textures.destroy();
	}
}

function symmetricDifference(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
	const result: string[] = [];
	for (const id of a) {
		if (!b.has(id)) {
			result.push(id);
		}
	}
	for (const id of b) {
		if (!a.has(id)) {
			result.push(id);
		}
	}
	return result;
}

function sameGrid(a: MapConfig, b: MapConfig): boolean {
	return (
		a.grid.type === b.grid.type &&
		a.grid.size === b.grid.size &&
		a.grid.units === b.grid.units &&
		a.grid.offsetX === b.grid.offsetX &&
		a.grid.offsetY === b.grid.offsetY
	);
}
