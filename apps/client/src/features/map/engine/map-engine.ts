import {
	defaultMapConfig,
	type MapConfig,
	type MapPoint,
	mapCanvasRect,
	mapConfigForLevel,
	mapSceneSize,
	type SceneLevelId,
	tokenCenter,
} from "@cogm/shared";
import {
	Application,
	Container,
	type FederatedPointerEvent,
	type Ticker,
	UPDATE_PRIORITY,
	type WebGLRenderer,
} from "pixi.js";
import { Viewport } from "pixi-viewport";
import { visionContains, type VisionSource } from "../vision/vision-model";
import { LightFieldCache, type LightField } from "../lighting/light-model";
import type {
	SceneDocStore,
	SceneDocStoreChange,
} from "../store/scene-doc-store";
import { WeatherRenderer } from "../weather/weather-renderer";
import { MapColorResolver } from "./colors";
import { DisposableBag, TypedEmitter } from "./emitter";
import { PressGesture } from "./gesture";
import {
	isCanvasKeyTarget,
	isComposingKey,
	isSpaceKey,
	resolveEngineShortcut,
} from "./keyboard";
import { getMapKeybindings, isActiveVoicePttEvent } from "./keybindings";
import { bindMapTickers } from "./pixi-tickers";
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
import { RenderScheduler } from "./render-scheduler";
import { GridRenderer } from "./renderers/grid-renderer";
import { MediaLayerRenderer } from "./renderers/media-layer-renderer";
import {
	type MapPointerEvent,
	type MapTool,
	type MapToolMode,
	type MapToolRegistration,
	ToolRegistry,
	ToolSwitcher,
} from "./tools";
import {
	clampView,
	initialViewState,
	type Rect,
	screenToScene,
	type ViewState,
	zoomLimits,
} from "./view";

export type BackgroundStatus = "idle" | "loading" | "ready" | "error";

/** 引擎 → React 的单向事件 */
export interface MapEngineEvents {
	"vision-perspective": { tokenId: string | null };
	vision: undefined;
	ready: undefined;
	error: { error: Error; fatal: boolean };
	/** 视图变化（平移 / 缩放 / 尺寸），按帧合并 */
	viewport: MapViewInfo;
	/** 指针在场景中的位置；离开画布时为 null */
	pointer: { world: MapPoint | null; screen: MapPoint | null };
	/** 选中集合变化（文档 id；token 选择由 select 工具维护） */
	selection: { ids: readonly string[] };
	/** 本机用户的目标集合（FVTT 式 targeting，仅本地，不进协议） */
	targets: { ids: readonly string[] };
	/** 指针悬停的文档 id（无悬停为 null） */
	hover: { id: string | null };
	tool: { mode: MapToolMode };
	/** 本机隐藏的图层集合变化（图层开关；仅影响本机显示） */
	layers: { hidden: readonly MapLayerId[] };
	background: { status: BackgroundStatus; error?: Error };
	/** 选中的 token 请求删除（Delete 键）：由 React 层确认后执行，没有监听者时不做任何事 */
	"delete-request": { ids: readonly string[] };
	/** 触屏长按 token：打开环形菜单；`screen` 为相对画布的屏幕坐标 */
	"token-menu": { tokenId: string; screen: MapPoint };
	/** 桌面右键查看棋子属性，双击查看关联人物。由 HUD 根据当前可见数据决定是否打开。 */
	"token-open": { tokenId: string; action: "properties" | "sheet" };
	/** 实际拖动棋子期间收起浮动操作条，避免挡住落点。 */
	"token-dragging": { active: boolean };
	/** 长按空白处（触屏与按住不动的指针）：预留给 ping（任务 9），选择工具只负责转发 */
	"long-press": {
		world: MapPoint;
		screen: MapPoint;
		pointerType: MapPointerEvent["pointerType"];
	};
	/** 桌面 Alt+左键点击：用于 ping（Shift 为强调 / 拉视角）。引擎吞掉这次按下，不交给当前工具 */
	"alt-click": { world: MapPoint; screen: MapPoint; shiftKey: boolean };
	/** 文档命令被服务端拒绝或失败：React 层负责提示 */
	"command-error": { error: Error };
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
	/** 重建引擎时沿用上次隐藏的图层 */
	hiddenLayers?: readonly MapLayerId[];
	signal?: AbortSignal;
}

const FALLBACK_MAX_TEXTURE_SIZE = 4096;

/** 视口还在动（平移 / 缩放 / 惯性 / 动画）时，最后一次位移之后继续逐帧渲染的时长 */
const VIEW_MOTION_TAIL_MS = 160;
/** 抬起手指 / 鼠标后给视口惯性留出的逐帧渲染时长 */
const POINTER_RELEASE_TAIL_MS = 400;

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
			id: "core:lowerBackground",
			layer: "background",
			create: () => new MediaLayerRenderer("lower"),
		},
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
		{ id: "core:weather", layer: "weather", create: () => new WeatherRenderer() },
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
 * - 按需渲染：画面静止时不渲染也不请求动画帧（见 `RenderScheduler`）。引擎自己已经在数据变化、
 *   引擎事件、指针 / 键盘输入、视口运动与尺寸变化时安排重绘；渲染器 / 工具在引擎看不到的地方改了
 *   显示对象（异步加载完成、定时器、外部状态订阅）要调用 `invalidate()`，需要连续帧的动画用
 *   `addFrameListener` / `holdFrames` / `animateFor` 申请。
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
	/** CSS 变量颜色解析（明暗 / 深色孤岛感知），渲染器经它取 token 颜色 */
	readonly colors: MapColorResolver;
	private readonly press = new PressGesture();
	private lastPointer: MapPointerEvent | null = null;
	private currentConfig: MapConfig;
	private currentLevelId: SceneLevelId;
	private canvasRect: Rect;
	private sceneDims: { width: number; height: number };
	private desiredTool: MapToolMode = "select";
	private readonly hiddenLayerIds = new Set<MapLayerId>();
	private selection: readonly string[] = [];
	private visionPerspective: string | null = null;
	private visionSources: readonly VisionSource[] | null = null;
	private readonly lighting = new LightFieldCache();
	private targetIds: readonly string[] = [];
	private hoverId: string | null = null;
	private capturedPointer: number | null = null;
	/** 修饰键手势（如 Ctrl+拖动标尺）借用的临时工具；手势结束即销毁 */
	private gestureTool: MapTool | null = null;
	private viewPending = false;
	private destroyed = false;
	private bgStatus: BackgroundStatus = "idle";
	private readonly scheduler: RenderScheduler;
	private lastViewport = { x: Number.NaN, y: Number.NaN, scale: Number.NaN };
	private lastPointerScreen: MapPoint | null = null;

	private constructor(
		host: HTMLElement,
		app: Application,
		options: MapEngineOptions,
		profile: QualityProfile,
		resolution: number,
		config: MapConfig,
	) {
		this.host = host;
		this.colors = new MapColorResolver(host);
		this.app = app;
		this.store = options.store;
		this.profile = profile;
		this.resolution = resolution;
		this.currentConfig = config;
		this.currentLevelId = options.store.getLevelId?.() ?? null;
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
		this.scheduler = new RenderScheduler({
			now: () => performance.now(),
			...bindMapTickers(app),
		});
		// 引擎事件（选择、悬停、工具、图层……）几乎都意味着画面要变；`pointer` 过于频繁，由输入处理按条件安排
		this.events.tap = (event) => {
			if (event !== "pointer") {
				this.scheduler.invalidate();
			}
		};
	}

	/** 异步创建并挂载到 `host`；`options.signal` 中止时释放已创建的资源并抛出 AbortError */
	static async create(
		host: HTMLElement,
		options: MapEngineOptions,
	): Promise<MapEngine> {
		const profile = qualityProfile(options.quality);
		const signals = readDeviceSignals();
		const resolution = resolveResolution(profile, signals.devicePixelRatio);
		const config = mapConfigForLevel(options.store.getMapConfig() ?? defaultMapConfig(), options.store.getLevelId?.() ?? null);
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
			// 渲染由引擎的 `RenderScheduler` 按需驱动，不用 Pixi 默认的逐帧渲染
			autoStart: false,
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
		// Pixi 的 TickerPlugin 默认把 `app.render` 挂在 ticker 上逐帧渲染；换成按需渲染
		app.ticker.remove(app.render, app);
		app.ticker.add(this.onFrame, this, UPDATE_PRIORITY.LOW);

		const canvas = app.canvas;
		canvas.tabIndex = 0;
		host.appendChild(canvas);
		app.stage.addChild(viewport);
		viewport.addChild(sceneRoot);
		// 场景根作为独立的渲染组：平移 / 缩放只改组的变换矩阵（一个 uniform），不用像普通子树那样
		// 逐帧把所有 token、绘图、贴图的顶点重新换算并打包上传
		sceneRoot.isRenderGroup = true;
		for (const id of MAP_LAYER_ORDER) {
			const layer = new Container({ label: `layer:${id}` });
			layer.sortableChildren = SORTABLE_LAYERS.has(id);
			layer.visible = !(options.hiddenLayers ?? []).includes(id);
			if (!layer.visible) {
				this.hiddenLayerIds.add(id);
			}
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
		if (this.store.temp) {
			this.bag.add(this.store.temp.subscribe(() => this.scheduler.invalidate()));
		}
		this.bag.add(this.colors.onChange(() => this.scheduler.invalidate()));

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
		this.scheduler.invalidate();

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
		this.scheduler.dispose();
		this.endChord();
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
		this.press.cancel();
		this.bag.dispose();
		this.colors.dispose();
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

	// ---------- 按需渲染 ----------

	/** 画面内容变了：下一帧重绘一次。可在任何时刻调用（多次调用合并，销毁后无效） */
	invalidate(): void {
		this.scheduler.invalidate();
	}

	/** 接下来 `ms` 毫秒内每帧都渲染（确定时长的过渡） */
	animateFor(ms: number): void {
		this.scheduler.animateFor(ms);
	}

	/** 申请持续渲染（视频底图等时长不定的动画）；返回的释放函数幂等 */
	holdFrames(): () => void {
		return this.scheduler.hold();
	}

	/**
	 * 注册逐帧回调并持续渲染，直到调用返回的注销函数。回调在渲染之前执行（`ticker` 的普通优先级），
	 * 适合 ping 扩散、淡入淡出这类逐帧推进的动画；动画结束时务必注销，否则引擎无法回到空闲。
	 */
	addFrameListener(listener: (ticker: Ticker) => void): () => void {
		const release = this.scheduler.hold();
		this.app.ticker.add(listener);
		let removed = false;
		return () => {
			if (removed) {
				return;
			}
			removed = true;
			if (!this.destroyed) {
				this.app.ticker.remove(listener);
			}
			release();
		};
	}

	/** 下一帧渲染之前执行一次（合并同一帧内的多次变化后统一重绘）；执行后自动重绘 */
	nextFrame(task: () => void): void {
		if (this.destroyed) {
			return;
		}
		const release = this.scheduler.hold();
		this.app.ticker.addOnce(() => {
			release();
			if (!this.destroyed) {
				task();
			}
		});
	}

	/** 已经渲染的帧数（调试 / 测试用） */
	get renderedFrames(): number {
		return this.scheduler.renderedFrames;
	}

	/** ticker 回调（低优先级，在视口与各动画推进之后）：判定视口运动，需要时渲染 */
	private readonly onFrame = (): void => {
		if (this.destroyed) {
			return;
		}
		this.trackViewportMotion();
		if (this.scheduler.frame()) {
			this.app.render();
		}
	};

	/**
	 * 视口位移 / 缩放（含惯性、动画）在 pixi-viewport 的 update 里推进，比较变换就能发现，
	 * 且只要还在动就持续渲染；停下后留一小段余量再进入空闲。
	 */
	private trackViewportMotion(): void {
		const { x, y } = this.viewport;
		const scale = this.viewport.scale.x;
		const last = this.lastViewport;
		if (x !== last.x || y !== last.y || scale !== last.scale) {
			last.x = x;
			last.y = y;
			last.scale = scale;
			this.scheduler.animateFor(VIEW_MOTION_TAIL_MS);
		}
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

	getVisionPerspective(): string | null {
		return this.visionPerspective;
	}

	setVisionPerspective(tokenId: string | null): void {
		if (tokenId !== null && !this.store.permissions.isGm) return;
		if (this.visionPerspective === tokenId) return;
		this.visionPerspective = tokenId;
		this.events.emit("vision-perspective", { tokenId });
	}

	private concealedTokens = new Set<string>();

	setConcealedTokens(next: Set<string>): void {
		if (next.size === this.concealedTokens.size && [...next].every((id) => this.concealedTokens.has(id))) return;
		this.concealedTokens = next;
		this.setVisibleVision(this.visionSources);
	}

	isTokenConcealed(id: string): boolean {
		return this.visionSources !== null && this.concealedTokens.has(id);
	}

	setVisibleVision(sources: readonly VisionSource[] | null): void {
		this.visionSources = sources;
		const visible = (id: string, preserveOwned = false) => {
			const token = this.store.getDoc("tokens", id);
			return token !== undefined && token !== null && (
				(preserveOwned && this.store.permissions.ownsToken(token)) ||
				(!this.isTokenConcealed(id) && this.canSeeWorld(tokenCenter(token, this.currentConfig.grid.size)))
			);
		};
		if (sources !== null) {
			this.setSelection(this.selection.filter((id) => visible(id, true)));
			this.setTargets(this.targetIds.filter((id) => visible(id)));
			if (this.hoverId !== null && !visible(this.hoverId)) this.setHover(null);
		}
		this.events.emit("vision", undefined);
	}

	getVisibleVision(): readonly VisionSource[] | null {
		return this.visionSources;
	}

	getLightField(): LightField {
		return this.lighting.get(
			this.currentConfig,
			this.store.getDocs("walls"),
			this.store.getDocs("lights"),
			this.store.getDocs("tokens"),
		);
	}

	canSeeWorld(point: MapPoint): boolean {
		return this.visionSources === null || visionContains(this.visionSources, point, this.getLightField());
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
		this.press.cancel();
		this.cancelCapture();
		this.desiredTool = mode;
		this.switcher.set(mode);
		if (this.switcher.mode !== mode) {
			this.switcher.clear();
		}
		this.events.emit("tool", { mode });
	}

	/** 本机隐藏的图层（图层开关）；不改动数据，也不影响其他人 */
	getHiddenLayers(): readonly MapLayerId[] {
		return MAP_LAYER_ORDER.filter((id) => this.hiddenLayerIds.has(id));
	}

	setLayerVisible(id: MapLayerId, visible: boolean): void {
		if (this.destroyed || this.hiddenLayerIds.has(id) === !visible) {
			return;
		}
		if (visible) {
			this.hiddenLayerIds.delete(id);
		} else {
			this.hiddenLayerIds.add(id);
		}
		this.layer(id).visible = visible;
		this.events.emit("layers", { hidden: this.getHiddenLayers() });
	}

	/** 底图加载状态（创建完成时可能已经在加载，供 React 同步初值） */
	get backgroundStatus(): BackgroundStatus {
		return this.bgStatus;
	}

	getSelection(): readonly string[] {
		return this.selection;
	}

	setSelection(ids: readonly string[]): void {
		if (sameIds(this.selection, ids)) {
			return;
		}
		this.selection = ids;
		this.store.followToken?.(ids.find((id) => {
			const token = this.store.getDoc("tokens", id);
			return !!token && this.store.permissions.ownsToken(token);
		}));
		this.events.emit("selection", { ids });
	}

	/** 本机的目标集合（FVTT 式 targeting）：仅本地，不广播 */
	getTargets(): readonly string[] {
		return this.targetIds;
	}

	setTargets(ids: readonly string[]): void {
		if (sameIds(this.targetIds, ids)) {
			return;
		}
		this.targetIds = ids;
		this.events.emit("targets", { ids });
	}

	/** 切换单个目标；`exclusive` 为 true 时替换整个目标集合（单选目标） */
	toggleTarget(id: string, exclusive = false): void {
		const present = this.targetIds.includes(id);
		if (exclusive) {
			this.setTargets(present && this.targetIds.length === 1 ? [] : [id]);
			return;
		}
		this.setTargets(
			present
				? this.targetIds.filter((current) => current !== id)
				: [...this.targetIds, id],
		);
	}

	getHover(): string | null {
		return this.hoverId;
	}

	setHover(id: string | null): void {
		if (this.hoverId === id) {
			return;
		}
		this.hoverId = id;
		this.events.emit("hover", { id });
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

	/** 文档命令失败（权限、越界、断线等）：交给 React 层提示，不影响引擎运行 */
	reportCommandError(error: unknown): void {
		if (!this.destroyed) {
			this.events.emit("command-error", { error: toError(error) });
		}
	}

	// ---------- 视图 ----------

	private screenSize(): { width: number; height: number } {
		return {
			width: this.app.screen.width,
			height: this.app.screen.height,
		};
	}

	/** 屏幕坐标（相对画布）是否落在画布范围内 */
	private isInsideCanvas(point: MapPoint): boolean {
		const { width, height } = this.screenSize();
		return point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height;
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

	/** 页面坐标（`clientX/Y`，如拖放事件）→ 场景坐标 */
	clientToScene(clientX: number, clientY: number): MapPoint {
		const rect = this.app.canvas.getBoundingClientRect();
		return screenToScene(
			{ x: clientX - rect.left, y: clientY - rect.top },
			this.getView(),
			this.screenSize(),
		);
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
			// 视口位移会被 `trackViewportMotion` 接力，这里先保证动画起步的几帧
			this.scheduler.animateFor(VIEW_MOTION_TAIL_MS);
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
		this.nextFrame(() => {
			this.viewPending = false;
			this.emitView();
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
		// 改变画布尺寸会清空绘图缓冲，必须重绘
		this.scheduler.invalidate();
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
		// 任何数据变化都可能改变画面；渲染器在各自的订阅里同步更新显示对象，下一帧统一绘出
		this.scheduler.invalidate();
		if (change.type === "reset") {
			this.setVisionPerspective(null);
			if (!change.levelChanged) this.setSelection([]);
			else this.setSelection(this.selection.filter((id) => this.store.getDoc("tokens", id)));
			this.setTargets([]);
			this.setHover(null);
			const nextLevelId = this.store.getLevelId?.() ?? null;
			const levelSwitched = nextLevelId !== this.currentLevelId;
			this.currentLevelId = nextLevelId;
			const config = this.store.getMapConfig();
			if (config) {
				const resetView =
					!change.levelChanged ||
					(levelSwitched && this.shouldResetViewOnLevelSwitch(config, nextLevelId));
				this.reconfigure(config, resetView);
			}
			return;
		}
		if (change.type === "config") {
			this.currentLevelId = this.store.getLevelId?.() ?? null;
			this.reconfigure(change.config, false);
			return;
		}
		if (change.type === "docs" && change.removedIds.length > 0) {
			const gone = new Set(change.removedIds);
			this.setSelection(this.selection.filter((id) => !gone.has(id)));
			this.setTargets(this.targetIds.filter((id) => !gone.has(id)));
			if (this.hoverId !== null && gone.has(this.hoverId)) {
				this.setHover(null);
			}
		}
	}

	private shouldResetViewOnLevelSwitch(
		rawConfig: MapConfig,
		nextLevelId: SceneLevelId,
	): boolean {
		const next = mapConfigForLevel(rawConfig, nextLevelId);
		if (
			next.initialView !== undefined ||
			this.currentConfig.initialView !== undefined
		) {
			return true;
		}
		const nextRect = mapCanvasRect(next);
		return (
			nextRect.x !== this.canvasRect.x ||
			nextRect.y !== this.canvasRect.y ||
			nextRect.width !== this.canvasRect.width ||
			nextRect.height !== this.canvasRect.height
		);
	}

	private reconfigure(config: MapConfig, resetView: boolean): void {
		const previous = this.currentConfig;
		config = mapConfigForLevel(config, this.store.getLevelId?.() ?? null);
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

	/** 当前接收指针 / 键盘输入的工具：修饰键手势进行中为临时工具，否则为当前模式的工具 */
	private activeTool(): MapTool | null {
		return this.gestureTool ?? this.switcher.tool;
	}

	private endChord(): void {
		const tool = this.gestureTool;
		this.gestureTool = null;
		tool?.destroy?.();
	}

	/** 修饰键手势：满足条件时由临时工具接管本次按下，接管成功返回 true */
	private beginChord(info: MapPointerEvent): boolean {
		if (
			info.button !== 0 ||
			info.pointerType !== "mouse" ||
			!(info.ctrlKey || info.metaKey)
		) {
			return false;
		}
		const chord = this.toolRegistry.findChord(this.switcher.mode, "ctrl");
		if (!chord) {
			return false;
		}
		const tool = chord.create({ engine: this, store: this.store });
		if (tool.onPointerDown?.(info) !== true) {
			tool.destroy?.();
			return false;
		}
		this.gestureTool = tool;
		return true;
	}

	private cancelCapture(): void {
		if (this.capturedPointer === null) {
			return;
		}
		const tool = this.activeTool();
		this.capturedPointer = null;
		this.viewport.plugins.resume("drag");
		tool?.onPointerCancel?.();
		this.endChord();
	}

	private releaseCapture(): void {
		if (this.capturedPointer === null) {
			return;
		}
		this.capturedPointer = null;
		this.viewport.plugins.resume("drag");
	}

	/** 是否正处于指针拖动、临时工具手势或视口平移中 */
	isPointerBusy(): boolean {
		return (
			this.capturedPointer !== null ||
			this.gestureTool !== null ||
			this.press.pointerId !== null ||
			this.viewport.input.count() > 0
		);
	}

	private bindInput(): void {
		const { viewport, app } = this;
		const canvas = app.canvas;
		let spaceHeld = false;
		const releaseSpace = () => {
			spaceHeld = false;
			window.removeEventListener("keydown", onSpaceDown);
		};
		this.bag.add(this.events.on("tool", releaseSpace));

		const onDown = (event: FederatedPointerEvent) => {
			canvas.focus({ preventScroll: true });
			this.scheduler.invalidate();
			// 多指手势（捏合缩放）打断工具接管与点按 / 长按判定，把控制权还给视口
			const otherPointer =
				viewport.input.count() > 1 ||
				(this.capturedPointer !== null && event.pointerId !== this.capturedPointer) ||
				(this.press.pointerId !== null && event.pointerId !== this.press.pointerId);
			if (otherPointer) {
				this.press.cancel();
				this.cancelCapture();
				return;
			}
			const info = this.toolEvent(event);
			this.lastPointer = info;
			if (this.switcher.mode === "select" && info.pointerType === "mouse") {
				// 快捷操作打断上次点击；空格平移和门、笔记等独立交互不登记空地点按。
				const shortcut = info.button === 0 && (info.altKey || info.ctrlKey || info.metaKey);
				const passThrough = !shortcut && (event.target !== viewport || (spaceHeld && info.button === 0));
				if (shortcut || passThrough) this.switcher.tool?.onPointerCancel?.();
				if (passThrough) return;
			}
			if (event.altKey && event.button === 0 && info.pointerType === "mouse") {
				this.events.emit("alt-click", {
					world: info.world,
					screen: info.screen,
					shiftKey: info.shiftKey,
				});
				return;
			}
			this.press.down(event.pointerId, info.screen, performance.now(), () => {
				const latest = this.lastPointer ?? info;
				this.activeTool()?.onLongPress?.(latest);
			});
			if (this.beginChord(info)) {
				this.capturedPointer = event.pointerId;
				viewport.plugins.pause("drag");
				return;
			}
			const tool = this.switcher.tool;
			if (!tool?.onPointerDown) {
				return;
			}
			if (tool.onPointerDown(info) === true) {
				this.capturedPointer = event.pointerId;
				viewport.plugins.pause("drag");
			}
		};
		const onMove = (event: FederatedPointerEvent) => {
			const info = this.toolEvent(event);
			this.lastPointer = info;
			this.press.move(event.pointerId, info.screen);
			// 光标在画布内移动（或正在拖动）才可能改变画面；Pixi 会在原地重发合成的 pointermove，位置没变就不重绘
			const previous = this.lastPointerScreen;
			this.lastPointerScreen = info.screen;
			const moved = previous === null || previous.x !== info.screen.x || previous.y !== info.screen.y;
			if (moved && (this.capturedPointer !== null || this.isInsideCanvas(info.screen))) {
				this.scheduler.invalidate();
			}
			this.events.emit("pointer", { world: info.world, screen: info.screen });
			const tool = this.activeTool();
			tool?.onPointerMove?.(info);
			canvas.style.cursor = tool?.getCursor?.() ?? "";
		};
		const onUp = (event: FederatedPointerEvent) => {
			// 抬起时视口惯性才开始推进，给它留出逐帧渲染的时间
			this.scheduler.animateFor(POINTER_RELEASE_TAIL_MS);
			const info = this.toolEvent(event);
			const outcome = this.press.up(event.pointerId, performance.now());
			if (this.capturedPointer === event.pointerId) {
				const tool = this.activeTool();
				this.releaseCapture();
				tool?.onPointerUp?.(info);
				this.endChord();
			} else if (outcome === "tap") {
				this.switcher.tool?.onTap?.(info);
			}
		};
		const onCancel = (event: FederatedPointerEvent) => {
			this.scheduler.animateFor(POINTER_RELEASE_TAIL_MS);
			this.press.cancel();
			if (this.capturedPointer === event.pointerId) {
				this.cancelCapture();
			}
		};
		viewport.on("pointerdown", onDown);
		viewport.on("globalpointermove", onMove);
		viewport.on("pointerup", onUp);
		viewport.on("pointerupoutside", onUp);
		viewport.on("pointercancel", onCancel);
		// 视口的平移阈值小于长按容差，短距离平移也不能触发空地点击或右键标尺撤点。
		viewport.on("drag-start", () => {
			this.press.cancel();
		});

		const onLeave = () => {
			this.lastPointerScreen = null;
			this.scheduler.invalidate();
			this.events.emit("pointer", { world: null, screen: null });
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				event.defaultPrevented ||
				isComposingKey(event) ||
				isActiveVoicePttEvent(event)
			) {
				return;
			}
			// 冒泡的空格交由 window 阶段处理，保证按键说话等常驻语音快捷键优先于地图工具。
			if (isSpaceKey(event) && event.bubbles && canvas.isConnected) {
				return;
			}
			if (this.activeTool()?.onKeyDown?.(event) === true) {
				this.scheduler.invalidate();
				event.preventDefault();
				return;
			}
			const action = resolveEngineShortcut(
				event,
				{
					isCanvasFocused: isCanvasKeyTarget(event, canvas),
					mode: this.desiredTool,
					hasSelect: this.toolRegistry.has("select"),
					hasRuler: this.toolRegistry.has("ruler"),
					isDragging: this.isPointerBusy(),
					hasChord: this.gestureTool !== null,
				},
				getMapKeybindings(),
			);
			if (!action) {
				return;
			}
			this.scheduler.invalidate();
			event.preventDefault();
			switch (action.kind) {
				case "toggle-ruler":
					this.setToolMode(this.desiredTool === "ruler" ? "select" : "ruler");
					break;
				case "exit-to-select":
					this.setToolMode("select");
					break;
				case "zoom": {
					const view = this.getView();
					this.setView({ center: view.center, scale: view.scale * action.factor });
					break;
				}
			}
		};
		// 在 document 冒泡时才为本次空格注册 window 监听，使按键说话等常驻快捷键
		// 始终先处理同一事件。地图只接管未被消费的空格，不依赖语音模块或加载顺序。
		const queueSpaceDown = (event: KeyboardEvent) => {
			if (!isSpaceKey(event)) return;
			// 上次事件若在 document 被停止传播，清掉尚未执行的一次性监听。
			if (!event.repeat) releaseSpace();
			window.addEventListener("keydown", onSpaceDown, { once: true });
		};
		const onSpaceDown = (event: KeyboardEvent) => {
			if (
				!isSpaceKey(event) ||
				!event.cancelable || event.defaultPrevented || isComposingKey(event) ||
				event.altKey
			) return;
			// 语音未消费且焦点在画布时，先交给当前活动工具（如活动标尺加路点）。
			if (
				event.target === canvas &&
				!event.repeat &&
				(this.gestureTool !== null || (!event.ctrlKey && !event.metaKey)) &&
				this.activeTool()?.onKeyDown?.(event) === true
			) {
				this.scheduler.invalidate();
				event.preventDefault();
				return;
			}
			if (
				this.switcher.mode !== "select" || this.gestureTool ||
				event.ctrlKey || event.metaKey
			) return;
			// 首次点击前允许鼠标悬停的地图响应，其他有焦点的控件始终自行处理。
			const hovering = event.target === document.body && this.lastPointerScreen &&
				this.isInsideCanvas(this.lastPointerScreen);
			if (event.target !== canvas && !hovering) return;
			if (!event.repeat) spaceHeld = true;
			if (spaceHeld) event.preventDefault();
		};
		const onSpaceUp = (event: KeyboardEvent) => {
			if (isSpaceKey(event)) releaseSpace();
		};
		const resetInput = () => {
			releaseSpace();
			this.press.cancel();
			viewport.input.clear();
			if (this.capturedPointer !== null) this.cancelCapture();
			else if (this.switcher.mode === "select") this.switcher.tool?.onPointerCancel?.();
		};
		// 上下文丢失后恢复时绘图缓冲是空的
		const onContextRestored = () => this.scheduler.invalidate();
		canvas.addEventListener("pointerleave", onLeave);
		canvas.addEventListener("keydown", onKeyDown);
		document.addEventListener("keydown", queueSpaceDown);
		window.addEventListener("keyup", onSpaceUp, true);
		window.addEventListener("blur", resetInput);
		canvas.addEventListener("blur", resetInput);
		canvas.addEventListener("pointercancel", resetInput);
		canvas.addEventListener("touchcancel", resetInput);
		canvas.addEventListener("webglcontextrestored", onContextRestored);

		const onViewportMoved = () => this.scheduleViewEmit();
		viewport.on("moved", onViewportMoved);
		viewport.on("zoomed", onViewportMoved);

		this.bag.add(() => {
			canvas.removeEventListener("pointerleave", onLeave);
			canvas.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("keydown", queueSpaceDown);
			releaseSpace();
			window.removeEventListener("keyup", onSpaceUp, true);
			window.removeEventListener("blur", resetInput);
			canvas.removeEventListener("blur", resetInput);
			canvas.removeEventListener("pointercancel", resetInput);
			canvas.removeEventListener("touchcancel", resetInput);
			canvas.removeEventListener("webglcontextrestored", onContextRestored);
		});
	}
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((id, index) => id === b[index]);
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
