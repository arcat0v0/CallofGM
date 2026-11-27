import {
	defaultMapConfig,
	type MapConfig,
	type MapPoint,
	mapCanvasRect,
	mapSceneSize,
} from "@cogm/shared";
import {
	Application,
	Container,
	type FederatedPointerEvent,
	type WebGLRenderer,
} from "pixi.js";
import { Viewport } from "pixi-viewport";
import type {
	SceneDocStore,
	SceneDocStoreChange,
} from "../store/scene-doc-store";
import { DisposableBag, TypedEmitter } from "./emitter";
import {
	LayerRendererRegistry,
	MAP_LAYER_ORDER,
	type MapLayerId,
	type MapLayerRenderer,
	type MapLayerRendererRegistration,
	type MapRenderContext,
	type MapViewInfo,
} from "./layers";
import {
	type MapQualityTier,
	type QualityProfile,
	qualityProfile,
	readDeviceSignals,
	resolveResolution,
} from "./quality";
import { GridRenderer } from "./renderers/grid-renderer";
import { MediaLayerRenderer } from "./renderers/media-layer-renderer";
import {
	type MapPointerEvent,
	type MapToolMode,
	type MapToolRegistration,
	ToolRegistry,
	ToolSwitcher,
} from "./tools";
import {
	clampView,
	initialViewState,
	type Rect,
	type ViewState,
	zoomLimits,
} from "./view";

export type BackgroundStatus = "idle" | "loading" | "ready" | "error";

/** 引擎 → React 的单向事件 */
export interface MapEngineEvents {
	ready: undefined;
	error: { error: Error; fatal: boolean };
	/** 视图变化（平移 / 缩放 / 尺寸），按帧合并 */
	viewport: MapViewInfo;
	/** 指针在场景中的位置；离开画布时为 null */
	pointer: { world: MapPoint | null; screen: MapPoint | null };
	/** 选中集合变化（token 选择在后续任务接入，这里是占位通道） */
	selection: { ids: readonly string[] };
	tool: { mode: MapToolMode };
	background: { status: BackgroundStatus; error?: Error };
}

export interface MapEngineOptions {
	store: SceneDocStore;
	quality: MapQualityTier;
	/** 重建引擎（如切换画质）时沿用上次的视角 */
	initialView?: ViewState;
	/** 额外的图层渲染器（后续任务在此注册 token / 标尺 / 模板 / 绘图等） */
	renderers?: readonly MapLayerRendererRegistration[];
	/** 交互工具（每种模式一个） */
	tools?: readonly MapToolRegistration[];
	toolMode?: MapToolMode;
	signal?: AbortSignal;
}

const FALLBACK_MAX_TEXTURE_SIZE = 4096;

/** 带有 z 排序需求的图层（其余图层按添加顺序） */
const SORTABLE_LAYERS: ReadonlySet<MapLayerId> = new Set([
	"tilesBelow",
	"drawings",
	"templates",
	"tokens",
	"tilesOverhead",
	"notes",
]);

function toError(value: unknown): Error {
	return value instanceof Error ? value : new Error(String(value));
}

/** 内置渲染器：底图、网格、前景 */
function coreRenderers(): MapLayerRendererRegistration[] {
	return [
		{
			id: "core:background",
			layer: "background",
			create: () => new MediaLayerRenderer("background"),
		},
		{ id: "core:grid", layer: "grid", create: () => new GridRenderer() },
		{
			id: "core:foreground",
			layer: "tilesOverhead",
			create: () => new MediaLayerRenderer("foreground"),
		},
	];
}

/**
 * 地图引擎：命令式封装 PixiJS v8 + pixi-viewport。
 *
 * - 视口世界坐标 = 含留白的画布矩形（原点在画布左上角），`sceneRoot` 平移 (padX, padY)，
 *   因此图层内一律使用「场景坐标」（原点在场景矩形左上角，留白区为负坐标），与文档数据一致。
 * - 图层自下而上固定为 `MAP_LAYER_ORDER`；后续任务经 `registerRenderer` / `registerTool`
 *   接入，不需要改动引擎。
 * - React 只通过 `events` 订阅状态；创建是异步的（`Application.init`），销毁可在任何时刻
 *   调用（StrictMode 双挂载安全）。
 */
export class MapEngine {
	readonly events = new TypedEmitter<MapEngineEvents>();
	readonly store: SceneDocStore;
	readonly profile: QualityProfile;
	readonly resolution: number;
	readonly maxTextureSize: number;

	private readonly app: Application;
	private readonly viewport: Viewport;
	private readonly sceneRoot = new Container({ label: "map-scene" });
	private readonly layerMap = new Map<MapLayerId, Container>();
	private readonly host: HTMLElement;
	private readonly renderRegistry = new LayerRendererRegistry();
	private readonly toolRegistry = new ToolRegistry();
	private readonly switcher: ToolSwitcher;
	private readonly mounted = new Map<
		string,
		{ renderer: MapLayerRenderer; bag: DisposableBag }
	>();
	private readonly bag = new DisposableBag();
	private currentConfig: MapConfig;
	private canvasRect: Rect;
	private sceneDims: { width: number; height: number };
	private desiredTool: MapToolMode = "select";
	private selection: readonly string[] = [];
	private capturedPointer: number | null = null;
	private viewPending = false;
	private destroyed = false;
	private bgStatus: BackgroundStatus = "idle";

	private constructor(
		host: HTMLElement,
		app: Application,
		options: MapEngineOptions,
		profile: QualityProfile,
		resolution: number,
		config: MapConfig,
	) {
		this.host = host;
		this.app = app;
		this.store = options.store;
		this.profile = profile;
		this.resolution = resolution;
		this.currentConfig = config;
		this.canvasRect = mapCanvasRect(config);
		this.sceneDims = mapSceneSize(config);
		this.maxTextureSize = readMaxTextureSize(app);
		this.viewport = new Viewport({
			screenWidth: app.screen.width,
			screenHeight: app.screen.height,
			worldWidth: this.canvasRect.width,
			worldHeight: this.canvasRect.height,
			events: app.renderer.events,
			ticker: app.ticker,
			passiveWheel: false,
			disableOnContextMenu: true,
		});
		this.switcher = new ToolSwitcher(this.toolRegistry, {
			engine: this,
			store: this.store,
		});
		this.desiredTool = options.toolMode ?? "select";
	}

	/** 异步创建并挂载到 `host`；`options.signal` 中止时释放已创建的资源并抛出 AbortError */
	static async create(
		host: HTMLElement,
		options: MapEngineOptions,
	): Promise<MapEngine> {
		const profile = qualityProfile(options.quality);
		const signals = readDeviceSignals();
		const resolution = resolveResolution(profile, signals.devicePixelRatio);
		const config = options.store.getMapConfig() ?? defaultMapConfig();
		const width = Math.max(1, host.clientWidth);
		const height = Math.max(1, host.clientHeight);

		const app = new Application();
		await app.init({
			width,
			height,
			resolution,
			autoDensity: true,
			antialias: profile.antialias,
			backgroundColor: config.backgroundColor,
			preference: "webgl",
			hello: false,
		});
		if (options.signal?.aborted || !host.isConnected) {
			app.destroy({ removeView: true }, { children: true });
			throw new DOMException("Aborted", "AbortError");
		}

		const engine = new MapEngine(host, app, options, profile, resolution, config);
		try {
			await engine.start(options);
		} catch (error) {
			engine.destroy();
			throw error;
		}
		return engine;
	}

	// ---------- 生命周期 ----------

	private async start(options: MapEngineOptions): Promise<void> {
		const { app, viewport, host, sceneRoot } = this;
		app.ticker.maxFPS = this.profile.maxFps;

		const canvas = app.canvas;
		canvas.tabIndex = 0;
		host.appendChild(canvas);
		app.stage.addChild(viewport);
		viewport.addChild(sceneRoot);
		for (const id of MAP_LAYER_ORDER) {
			const layer = new Container({ label: `layer:${id}` });
			layer.sortableChildren = SORTABLE_LAYERS.has(id);
			this.layerMap.set(id, layer);
			sceneRoot.addChild(layer);
		}

		viewport
			.drag({ mouseButtons: "all", wheel: false })
			.pinch()
			.wheel({ trackpadPinch: true })
			.decelerate({ friction: 0.92 })
			.clamp({ direction: "all", underflow: "center" });
		this.applyGeometry(this.currentConfig);

		this.bindInput();
		this.bindHostResize();
		this.bag.add(this.store.subscribe((change) => this.onStoreChange(change)));

		for (const registration of coreRenderers()) {
			this.renderRegistry.register(registration);
		}
		for (const registration of options.renderers ?? []) {
			this.renderRegistry.register(registration);
		}
		for (const registration of options.tools ?? []) {
			this.toolRegistry.register(registration);
		}
		this.switcher.set(this.desiredTool);

		const screen = this.screenSize();
		const view =
			options.initialView === undefined
				? initialViewState(this.currentConfig, screen)
				: clampView(options.initialView, screen, this.canvasRect);
		this.applyView(view);

		const mounts = this.renderRegistry
			.list()
			.map((registration) => this.mountRenderer(registration));
		await Promise.all(mounts);
		this.emitView();
		this.events.emit("ready", undefined);
	}

	destroy(): void {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;
		this.switcher.clear();
		for (const { renderer, bag } of [...this.mounted.values()].reverse()) {
			bag.dispose();
			try {
				renderer.destroy();
			} catch {
				// 单个渲染器销毁失败不阻断其余清理
			}
		}
		this.mounted.clear();
		this.bag.dispose();
		this.events.clear();
		const gl = (this.app.renderer as Partial<WebGLRenderer> | undefined)?.gl;
		const loseContext = gl?.getExtension("WEBGL_lose_context");
		try {
			this.viewport.destroy({ children: true });
			this.app.destroy({ removeView: true }, { children: true });
		} finally {
			// 尽早归还 WebGL 上下文（移动端上下文数量有限，StrictMode 会连续创建两个）
			loseContext?.loseContext();
		}
	}

	get isDestroyed(): boolean {
		return this.destroyed;
	}

	// ---------- 访问器（渲染器 / 工具使用） ----------

	get canvas(): HTMLCanvasElement {
		return this.app.canvas;
	}

	get config(): MapConfig {
		return this.currentConfig;
	}

	/** 场景矩形（不含留白）的像素尺寸 */
	get sceneSize(): { width: number; height: number } {
		return this.sceneDims;
	}

	/** 含留白的画布矩形（场景坐标） */
	get canvasBounds(): Rect {
		return this.canvasRect;
	}

	get pixi(): { app: Application; viewport: Viewport } {
		return { app: this.app, viewport: this.viewport };
	}

	/** 图层容器（场景坐标系） */
	layer(id: MapLayerId): Container {
		const layer = this.layerMap.get(id);
		if (!layer) {
			throw new Error(`Unknown map layer: ${id}`);
		}
		return layer;
	}

	/** 注册并立即挂载图层渲染器；返回注销函数 */
	registerRenderer(registration: MapLayerRendererRegistration): () => void {
		const unregister = this.renderRegistry.register(registration);
		void this.mountRenderer(registration);
		return () => {
			unregister();
			this.unmountRenderer(registration.id);
		};
	}

	/** 注册交互工具；若正是当前期望的模式则立即激活 */
	registerTool(registration: MapToolRegistration): () => void {
		const unregister = this.toolRegistry.register(registration);
		if (registration.mode === this.desiredTool) {
			this.switcher.set(registration.mode);
		}
		return () => {
			if (this.switcher.mode === registration.mode) {
				this.switcher.clear();
			}
			unregister();
		};
	}

	get toolMode(): MapToolMode {
		return this.desiredTool;
	}

	/** 切换交互模式；该模式尚无工具时只记录期望值，工具注册后自动激活 */
	setToolMode(mode: MapToolMode): void {
		this.desiredTool = mode;
		this.switcher.set(mode);
		if (this.switcher.mode !== mode) {
			this.switcher.clear();
		}
		this.cancelCapture();
		this.events.emit("tool", { mode });
	}

	/** 底图加载状态（创建完成时可能已经在加载，供 React 同步初值） */
	get backgroundStatus(): BackgroundStatus {
		return this.bgStatus;
	}

	getSelection(): readonly string[] {
		return this.selection;
	}

	setSelection(ids: readonly string[]): void {
		this.selection = ids;
		this.events.emit("selection", { ids });
	}

	/** 交给 React 展示的状态汇报（底图加载进度等） */
	setBackgroundStatus(status: BackgroundStatus, error?: unknown): void {
		if (this.destroyed) {
			return;
		}
		this.bgStatus = status;
		this.events.emit("background", {
			status,
			...(error === undefined ? {} : { error: toError(error) }),
		});
		if (status === "error") {
			this.reportError(error, false);
		}
	}

	reportError(error: unknown, fatal: boolean): void {
		if (!this.destroyed) {
			this.events.emit("error", { error: toError(error), fatal });
		}
	}

	// ---------- 视图 ----------

	private screenSize(): { width: number; height: number } {
		return {
			width: this.app.screen.width,
			height: this.app.screen.height,
		};
	}

	/** 视口世界坐标 → 场景坐标 */
	private worldToScene(point: MapPoint): MapPoint {
		return { x: point.x + this.canvasRect.x, y: point.y + this.canvasRect.y };
	}

	private sceneToWorld(point: MapPoint): MapPoint {
		return { x: point.x - this.canvasRect.x, y: point.y - this.canvasRect.y };
	}

	getView(): ViewState {
		const center = this.viewport.center;
		return {
			center: this.worldToScene({ x: center.x, y: center.y }),
			scale: this.viewport.scaled,
		};
	}

	/** 设置视图（会被夹取到画布范围内） */
	setView(view: ViewState): void {
		this.applyView(clampView(view, this.screenSize(), this.canvasRect));
		this.scheduleViewEmit();
	}

	/** 平移到场景中的某点（可选缩放 / 动画），如 ping 拉视角、回合追踪定位 */
	focusOn(
		point: MapPoint,
		options: { scale?: number; animate?: boolean } = {},
	): void {
		const target = clampView(
			{ center: point, scale: options.scale ?? this.getView().scale },
			this.screenSize(),
			this.canvasRect,
		);
		if (options.animate) {
			this.viewport.animate({
				time: 350,
				position: this.sceneToWorld(target.center),
				scale: target.scale,
				ease: "easeInOutSine",
			});
			return;
		}
		this.applyView(target);
		this.scheduleViewEmit();
	}

	/** 让整个场景矩形适应屏幕 */
	fitScene(): void {
		this.setView(initialViewState({ ...this.currentConfig, initialView: undefined }, this.screenSize()));
	}

	private applyView(view: ViewState): void {
		const world = this.sceneToWorld(view.center);
		this.viewport.setZoom(view.scale, true);
		this.viewport.moveCenter(world.x, world.y);
	}

	private applyZoomLimits(): void {
		const limits = zoomLimits(this.screenSize(), this.canvasRect);
		this.viewport.clampZoom({ minScale: limits.min, maxScale: limits.max });
	}

	/** 场景几何变化后同步世界尺寸、偏移、缩放限制与背景色 */
	private applyGeometry(config: MapConfig): void {
		this.currentConfig = config;
		this.canvasRect = mapCanvasRect(config);
		this.sceneDims = mapSceneSize(config);
		this.sceneRoot.position.set(-this.canvasRect.x, -this.canvasRect.y);
		const screen = this.screenSize();
		this.viewport.resize(
			screen.width,
			screen.height,
			this.canvasRect.width,
			this.canvasRect.height,
		);
		this.app.renderer.background.color = config.backgroundColor;
		this.applyZoomLimits();
	}

	viewInfo(): MapViewInfo {
		const bounds = this.viewport.getVisibleBounds();
		const origin = this.worldToScene({ x: bounds.x, y: bounds.y });
		return {
			view: this.getView(),
			visible: {
				x: origin.x,
				y: origin.y,
				width: bounds.width,
				height: bounds.height,
			},
			screen: this.screenSize(),
			resolution: this.resolution,
			quality: this.profile,
		};
	}

	private scheduleViewEmit(): void {
		if (this.viewPending || this.destroyed) {
			return;
		}
		this.viewPending = true;
		this.app.ticker.addOnce(() => {
			this.viewPending = false;
			if (!this.destroyed) {
				this.emitView();
			}
		});
	}

	private emitView(): void {
		const info = this.viewInfo();
		for (const { renderer } of this.mounted.values()) {
			renderer.onViewChanged?.(info);
		}
		this.events.emit("viewport", info);
	}

	/** 宿主元素尺寸变化：保持视图中心，重新夹取 */
	resize(width?: number, height?: number): void {
		if (this.destroyed) {
			return;
		}
		const nextWidth = Math.max(1, Math.round(width ?? this.host.clientWidth));
		const nextHeight = Math.max(1, Math.round(height ?? this.host.clientHeight));
		const before = this.screenSize();
		if (nextWidth === before.width && nextHeight === before.height) {
			return;
		}
		const view = this.getView();
		this.app.renderer.resize(nextWidth, nextHeight);
		this.viewport.resize(
			nextWidth,
			nextHeight,
			this.canvasRect.width,
			this.canvasRect.height,
		);
		this.applyZoomLimits();
		this.applyView(
			clampView(view, { width: nextWidth, height: nextHeight }, this.canvasRect),
		);
		this.scheduleViewEmit();
	}

	private bindHostResize(): void {
		if (typeof ResizeObserver === "undefined") {
			return;
		}
		const observer = new ResizeObserver(() => this.resize());
		observer.observe(this.host);
		this.bag.add(() => observer.disconnect());
	}

	// ---------- 数据变化 ----------

	private onStoreChange(change: SceneDocStoreChange): void {
		if (this.destroyed) {
			return;
		}
		if (change.type === "reset") {
			const config = this.store.getMapConfig();
			if (config) {
				this.reconfigure(config, true);
			}
			return;
		}
		if (change.type === "config") {
			this.reconfigure(change.config, false);
		}
	}

	private reconfigure(config: MapConfig, resetView: boolean): void {
		const previous = this.currentConfig;
		const view = this.getView();
		this.applyGeometry(config);
		const screen = this.screenSize();
		this.applyView(
			resetView
				? initialViewState(config, screen)
				: clampView(view, screen, this.canvasRect),
		);
		for (const { renderer } of this.mounted.values()) {
			renderer.onConfigChanged?.(config, previous);
		}
		this.scheduleViewEmit();
	}

	// ---------- 渲染器 ----------

	private async mountRenderer(
		registration: MapLayerRendererRegistration,
	): Promise<void> {
		if (this.destroyed || this.mounted.has(registration.id)) {
			return;
		}
		const renderer = registration.create();
		const bag = new DisposableBag();
		this.mounted.set(registration.id, { renderer, bag });
		const context: MapRenderContext = {
			engine: this,
			store: this.store,
			layer: this.layer(registration.layer),
			bag,
		};
		try {
			await renderer.mount(context);
		} catch (error) {
			this.reportError(error, false);
		}
	}

	private unmountRenderer(id: string): void {
		const entry = this.mounted.get(id);
		if (!entry) {
			return;
		}
		this.mounted.delete(id);
		entry.bag.dispose();
		entry.renderer.destroy();
	}

	// ---------- 输入 ----------

	private toolEvent(event: FederatedPointerEvent): MapPointerEvent {
		const local = this.sceneRoot.toLocal(event.global);
		return {
			world: { x: local.x, y: local.y },
			screen: { x: event.global.x, y: event.global.y },
			button: event.button,
			buttons: event.buttons,
			pointerId: event.pointerId,
			pointerType: event.pointerType as MapPointerEvent["pointerType"],
			isPrimary: event.isPrimary,
			shiftKey: event.shiftKey,
			ctrlKey: event.ctrlKey,
			altKey: event.altKey,
			metaKey: event.metaKey,
			original: event,
		};
	}

	private cancelCapture(): void {
		if (this.capturedPointer === null) {
			return;
		}
		this.capturedPointer = null;
		this.viewport.plugins.resume("drag");
		this.switcher.tool?.onPointerCancel?.();
	}

	private releaseCapture(): void {
		if (this.capturedPointer === null) {
			return;
		}
		this.capturedPointer = null;
		this.viewport.plugins.resume("drag");
	}

	private bindInput(): void {
		const { viewport, app } = this;
		const canvas = app.canvas;

		const onDown = (event: FederatedPointerEvent) => {
			canvas.focus({ preventScroll: true });
			// 多指手势（捏合缩放）打断工具接管，把控制权还给视口
			if (this.capturedPointer !== null && event.pointerId !== this.capturedPointer) {
				this.cancelCapture();
				return;
			}
			const tool = this.switcher.tool;
			if (!tool?.onPointerDown) {
				return;
			}
			if (tool.onPointerDown(this.toolEvent(event)) === true) {
				this.capturedPointer = event.pointerId;
				viewport.plugins.pause("drag");
			}
		};
		const onMove = (event: FederatedPointerEvent) => {
			const info = this.toolEvent(event);
			this.events.emit("pointer", { world: info.world, screen: info.screen });
			const tool = this.switcher.tool;
			tool?.onPointerMove?.(info);
			canvas.style.cursor = tool?.getCursor?.() ?? "";
		};
		const onUp = (event: FederatedPointerEvent) => {
			if (this.capturedPointer === event.pointerId) {
				this.releaseCapture();
				this.switcher.tool?.onPointerUp?.(this.toolEvent(event));
			}
		};
		const onCancel = (event: FederatedPointerEvent) => {
			if (this.capturedPointer === event.pointerId) {
				this.cancelCapture();
			}
		};
		viewport.on("pointerdown", onDown);
		viewport.on("globalpointermove", onMove);
		viewport.on("pointerup", onUp);
		viewport.on("pointerupoutside", onUp);
		viewport.on("pointercancel", onCancel);

		const onLeave = () => {
			this.events.emit("pointer", { world: null, screen: null });
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (this.switcher.tool?.onKeyDown?.(event) === true) {
				event.preventDefault();
			}
		};
		canvas.addEventListener("pointerleave", onLeave);
		canvas.addEventListener("keydown", onKeyDown);

		const onViewportMoved = () => this.scheduleViewEmit();
		viewport.on("moved", onViewportMoved);
		viewport.on("zoomed", onViewportMoved);

		this.bag.add(() => {
			canvas.removeEventListener("pointerleave", onLeave);
			canvas.removeEventListener("keydown", onKeyDown);
		});
	}
}

function readMaxTextureSize(app: Application): number {
	try {
		const gl = (app.renderer as Partial<WebGLRenderer>).gl;
		const size = gl?.getParameter(gl.MAX_TEXTURE_SIZE) as number | undefined;
		return typeof size === "number" && size > 0 ? size : FALLBACK_MAX_TEXTURE_SIZE;
	} catch {
		return FALLBACK_MAX_TEXTURE_SIZE;
	}
}
