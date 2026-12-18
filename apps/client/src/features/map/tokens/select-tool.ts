/**
 * 选择工具（`select` 模式）：点选、Shift 追加、框选、拖动移动、方向键微移、Delete、`T` 目标。
 *
 * 桌面交互约定：
 * - 左键点 token：选中；Shift+点：追加 / 取消；拖动已选 token：整组移动（吸附网格，按住 Shift 临时关闭吸附）；
 * - 空白处左键拖动框选，Shift 追加；触屏单指默认平移，打开 boxMode 后框选；
 * - 右键点 token 查看属性，双击查看人物卡；右键 / 中键 / 空格加左键拖动平移，滚轮缩放由视口处理；
 * - 点空白处取消选择；方向键移动一格；Delete / Backspace 请求删除；`T` 切换目标；Esc 取消拖动或清空选择；
 * - 触屏长按 token 打开环形菜单（`token-menu` 事件），长按空白处转发 `long-press`（ping 预留）。
 *
 * 权限只做客户端门控（`token-permissions`），最终裁决在服务端；服务端拒绝时位置回弹并报 `command-error`。
 * 本文件不依赖 Pixi 运行时，引擎与存储经窄接口注入，便于单测。
 */
import {
	dedupeMapPoints,
	MAX_TOKEN_MOVE_WAYPOINTS,
	type MapGrid,
	type MapPoint,
	type SceneDoc,
	testMovement,
	type TokenMovementMode,
	type WallData,
	WallQuadtree,
} from "@cogm/shared";
import { MapCommandError } from "@/stores/play/slices/map-slice";
import { isComposingKey } from "../engine/keyboard";
import {
	getMapKeybindings,
	type MapKeybindings,
	matchesKeybinding,
} from "../engine/keybindings";
import type { MapEngine } from "../engine/map-engine";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapPointerEvent, MapTool } from "../engine/tools";
import {
	publishTokenDragRuler,
	type TokenDragBlockedSegment,
	type TokenDragRulerPath,
} from "../measure/drag-ruler";
import {
	applyElementSelection,
	type SelectableElement,
	type SelectableElements,
} from "../selection/element-picker";
import type {
	SceneDocPatch,
	SceneDocStore,
	SceneDocStoreChange,
} from "../store/scene-doc-store";
import {
	applyTapOutcome,
	type ClickSelectionOutcome,
	mergeBoxSelection,
	selectOnPress,
} from "./selection-math";
import {
	computeDragPositions,
	type DragOrigin,
	DragPreviewScheduler,
} from "./token-drag";
import {
	normalizeRect,
	pickTopToken,
	type TokenDoc,
	tokenPixelSize,
	tokensInRect,
} from "./token-geometry";
import type { TokenInteraction } from "./token-interaction";
import {
	canDeleteToken,
	canMoveToken,
	filterTokens,
} from "./token-permissions";
import { ARROW_KEY_DIRECTIONS, clampTopLeft, nudgeTopLeft } from "./token-snap";
import { visibleTokens } from "./visible-tokens";

/** 选择工具实际用到的引擎能力（MapEngine 的子集，便于测试时注入） */
export type SelectToolEngine = Pick<
	MapEngine,
	| "config"
	| "canvasBounds"
	| "getHiddenLayers"
	| "getVisibleVision"
	| "canSeeWorld"
	| "isTokenConcealed"
	| "getSelection"
	| "setSelection"
	| "setToolMode"
	| "getTargets"
	| "setTargets"
	| "toggleTarget"
	| "getHover"
	| "setHover"
	| "reportCommandError"
> & {
	events: Pick<MapEngine["events"], "emit">;
};

export type SelectToolStore = Pick<
	SceneDocStore,
	"getDocs" | "getLevelId" | "update" | "remove" | "permissions" | "temp"
> &
	Partial<Pick<SceneDocStore, "kind" | "subscribe">>;

/**
 * 仅团内实时地图中的主持人允许使用本机「无约束移动」开关：
 * - 玩家 / 观战者未授权绝不能开；
 * - 模组编辑器保留原有自由编辑，不需要开关；
 * - 独立只读预览禁止开启。
 */
export function canUseFreeMove(
	store: Pick<SelectToolStore, "kind" | "permissions">,
): boolean {
	return (
		store.permissions.isGm &&
		store.permissions.canCreate("tokens") &&
		store.kind !== "module"
	);
}

export type MovePathKeyAction = "add-waypoint" | "remove-waypoint";

/**
 * 棋子拖动路径快捷键映射：默认 `F` 加路点、`Backspace` 撤路点（跟随本机自定义键位，允许按住 Shift 取消吸附时触发）。
 * 亦可通过 `SelectToolDeps.resolveMovePathKeyAction` 覆写，或直接调用
 * `SelectTool.addDragWaypoint()` / `SelectTool.removeDragWaypoint()`。
 */
export function matchMovePathKeyAction(
	event: KeyboardEvent,
	bindings: Readonly<MapKeybindings> = getMapKeybindings(),
): MovePathKeyAction | null {
	if (matchesKeybinding(event, bindings.addWaypoint, { allowShift: true })) {
		return "add-waypoint";
	}
	if (
		matchesKeybinding(event, bindings.undoWaypoint, {
			allowShift: true,
			allowRepeat: true,
		})
	) {
		return "remove-waypoint";
	}
	return null;
}

/** 框选矩形的显示（Pixi 实现见 `box-overlay.ts`）；`null` 隐藏 */
export interface BoxOverlay {
	show(
		rect: { x: number; y: number; width: number; height: number } | null,
	): void;
	destroy?(): void;
}

type Listener = () => void;

/** 选择与目标工具的用户设置：触屏上用开关代替 Shift 修饰键；GM 本机无约束移动开关默认关闭 */
export class SelectToolSettings {
	private box = false;
	private additiveTarget = false;
	private unconstrainedMove = false;
	private readonly listeners = new Set<Listener>();

	get boxMode(): boolean {
		return this.box;
	}

	setBoxMode(value: boolean): void {
		if (this.box === value) {
			return;
		}
		this.box = value;
		this.notify();
	}

	/** 目标模式下的多选追加开关（无键盘触屏逐枚增减或追加框选） */
	get targetAdditive(): boolean {
		return this.additiveTarget;
	}

	setTargetAdditive(value: boolean): void {
		if (this.additiveTarget === value) {
			return;
		}
		this.additiveTarget = value;
		this.notify();
	}

	/** GM 本机无约束移动（穿墙拖动）开关；默认关闭，换图或失权后自动关闭 */
	get freeMove(): boolean {
		return this.unconstrainedMove;
	}

	setFreeMove(value: boolean): void {
		if (this.unconstrainedMove === value) {
			return;
		}
		this.unconstrainedMove = value;
		this.notify();
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		for (const listener of [...this.listeners]) {
			listener();
		}
	}
}

export interface SelectToolDeps {
	engine: SelectToolEngine;
	store: SelectToolStore;
	interaction: TokenInteraction;
	settings: SelectToolSettings;
	overlay: BoxOverlay;
	elements?: SelectableElements;
	/** 每次拖动新建一个预览调度器（测试可注入假实现） */
	createScheduler?: (store: SelectToolStore) => DragPreviewScheduler;
	/** 拖动路径快捷键解析挂接点（缺省使用 `matchMovePathKeyAction`） */
	resolveMovePathKeyAction?: (event: KeyboardEvent) => MovePathKeyAction | null;
}

/** 鼠标拖动判定阈值（屏幕像素）；触屏手指抖动大，阈值更宽 */
export const DRAG_SLOP_MOUSE_PX = 4;
export const DRAG_SLOP_TOUCH_PX = 10;
const DOUBLE_CLICK_MS = 350;

function distance(a: MapPoint, b: MapPoint): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function isPlainMouseClick(event: MapPointerEvent): boolean {
	return (
		event.pointerType === "mouse" &&
		event.button === 0 &&
		!event.shiftKey &&
		!event.ctrlKey &&
		!event.metaKey &&
		!event.altKey
	);
}

type TokenGesture = {
	kind: "token";
	pointerId: number;
	pointerType: MapPointerEvent["pointerType"];
	hitId: string;
	startWorld: MapPoint;
	startScreen: MapPoint;
	origins: DragOrigin[];
	onTap: ClickSelectionOutcome["onTap"];
	clickStarted: number | null;
	dragging: boolean;
	longPressed: boolean;
	/** 左键拖动期间右键是否处于按下状态，用于识别右键点按撤点（防止拖动每帧重复触发） */
	rightChordDown: boolean;
	scheduler: DragPreviewScheduler | null;
	positions: Map<string, MapPoint>;
	/** 已确认的中间路点（每步按主棋子统一位移记录各被拖棋子的左上角坐标） */
	waypoints: Array<Map<string, MapPoint>>;
};

type BoxGesture = {
	kind: "box";
	pointerId: number;
	startWorld: MapPoint;
	startScreen: MapPoint;
	additive: boolean;
	moved: boolean;
};

type Gesture = TokenGesture | BoxGesture;

function buildScheduler(store: SelectToolStore): DragPreviewScheduler {
	return new DragPreviewScheduler({
		send: (tokenId, position, options) =>
			store.temp?.sendDragPreview(tokenId, position, options),
	});
}

export class SelectTool implements MapTool {
	private gesture: Gesture | null = null;
	private lastClick: { id: string; at: number; screen: MapPoint } | null = null;
	/** 右键始终交给视口拖动，只记录点按候选。 */
	private rightPress: {
		id: string;
		screen: MapPoint;
		pointerId: number;
	} | null = null;
	private hovering = false;
	private readonly unsubscribeStore: (() => void) | null = null;
	private readonly unsubscribeSettings: (() => void) | null = null;
	private wallCache: {
		source: readonly SceneDoc<"walls">[];
		includeHidden: boolean;
		index: WallQuadtree<WallData>;
	} | null = null;

	constructor(private readonly deps: SelectToolDeps) {
		if (deps.settings.freeMove && !canUseFreeMove(deps.store)) {
			deps.settings.setFreeMove(false);
		}
		this.unsubscribeStore =
			deps.store.subscribe?.((change) => this.onStoreChange(change)) ?? null;
		this.unsubscribeSettings = deps.settings.subscribe(() => {
			if (this.deps.settings.freeMove && !canUseFreeMove(this.deps.store)) {
				this.deps.settings.setFreeMove(false);
				return;
			}
			if (this.gesture?.kind === "token" && this.gesture.dragging) {
				this.updateDragRuler(this.gesture, this.gesture.positions);
			}
		});
	}

	deactivate(): void {
		this.abort();
		this.deps.engine.setHover(null);
	}

	destroy(): void {
		this.unsubscribeStore?.();
		this.unsubscribeSettings?.();
		this.abort();
		this.deps.overlay.destroy?.();
	}

	// ---------- 辅助 ----------

	private get grid(): MapGrid {
		return gridFromConfig(this.deps.engine.config.grid);
	}

	private tokens(): readonly TokenDoc[] {
		const { engine, store } = this.deps;
		return visibleTokens(engine, store);
	}

	private pickElement(point: MapPoint): SelectableElement | null {
		return this.deps.elements?.pick(point) ?? null;
	}

	private origin(token: TokenDoc, grid: MapGrid): DragOrigin {
		const override = this.deps.interaction.get(token.id);
		return {
			id: token.id,
			topLeft: override ?? { x: token.x, y: token.y },
			size: tokenPixelSize(token, grid.size),
		};
	}

	private movableOrigins(ids: readonly string[], grid: MapGrid): DragOrigin[] {
		const { permissions } = this.deps.store;
		return filterTokens(this.tokens(), ids, (token) =>
			canMoveToken(permissions, token),
		).map((token) => this.origin(token, grid));
	}

	// ---------- 指针 ----------

	getCursor(): string {
		if (this.gesture?.kind === "token" && this.gesture.dragging) {
			return "grabbing";
		}
		if (this.deps.settings.boxMode || this.gesture?.kind === "box") {
			return "crosshair";
		}
		return this.hovering ? "pointer" : "";
	}

	onPointerDown(event: MapPointerEvent): boolean {
		// 左键按住拖动棋子期间，若收到右键按下（部分浏览器/合成事件），只撤掉最后一个 F 路点：
		// 不提前提交、不破坏左键手势、不设置 rightPress，无路点时不删除也不打开 HUD。
		if (
			this.gesture?.kind === "token" &&
			event.pointerType === "mouse" &&
			event.button === 2
		) {
			if (this.gesture.dragging && !this.gesture.rightChordDown) {
				this.gesture.rightChordDown = true;
				this.removeDragWaypoint();
			} else {
				this.gesture.rightChordDown = true;
			}
			return true;
		}
		this.rightPress = null;
		const plainClick = isPlainMouseClick(event);
		if (!plainClick) this.lastClick = null;
		const picked = this.pickElement(event.world);
		if (
			event.pointerType === "mouse" &&
			event.button === 2 &&
			event.isPrimary
		) {
			const hit =
				picked?.collection === "tokens"
					? picked
					: this.deps.elements
						? undefined
						: pickTopToken(this.tokens(), this.grid.size, event.world);
			if (hit) {
				this.deps.elements?.clear();
				this.rightPress = {
					id: hit.id,
					screen: event.screen,
					pointerId: event.pointerId,
				};
			}
			return false;
		}
		if (event.button !== 0 || !event.isPrimary) {
			return false;
		}
		const { engine, settings } = this.deps;
		const grid = this.grid;
		if (picked && picked.collection !== "tokens" && this.deps.elements) {
			this.lastClick = null;
			applyElementSelection(engine, this.deps.elements, picked);
			return true;
		}
		const tokenId =
			picked?.collection === "tokens"
				? picked.id
				: this.deps.elements
					? undefined
					: pickTopToken(this.tokens(), grid.size, event.world)?.id;
		if (tokenId) {
			this.deps.elements?.clear();
			const outcome = selectOnPress({
				current: engine.getSelection(),
				hitId: tokenId,
				additive: event.shiftKey,
			});
			engine.setSelection(outcome.selection);
			this.gesture = {
				kind: "token",
				pointerId: event.pointerId,
				pointerType: event.pointerType,
				hitId: tokenId,
				startWorld: event.world,
				startScreen: event.screen,
				origins: this.movableOrigins(outcome.selection, grid),
				onTap: outcome.onTap,
				clickStarted: plainClick
					? (event.original?.timeStamp ?? performance.now())
					: null,
				dragging: false,
				longPressed: false,
				rightChordDown: (event.buttons & 2) !== 0,
				scheduler: null,
				positions: new Map(),
				waypoints: [],
			};
			return true;
		}
		this.deps.elements?.clear();
		this.lastClick = null;
		if (event.pointerType === "mouse" || settings.boxMode || event.shiftKey) {
			this.gesture = {
				kind: "box",
				pointerId: event.pointerId,
				startWorld: event.world,
				startScreen: event.screen,
				// Shift 追加到已有选择；开关模式（触屏）从头框选
				additive: event.shiftKey,
				moved: false,
			};
			return true;
		}
		return false;
	}

	onPointerMove(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture) {
			if (
				this.rightPress &&
				distance(this.rightPress.screen, event.screen) > DRAG_SLOP_MOUSE_PX
			) {
				this.rightPress = null;
			}
			this.updateHover(event);
			return;
		}
		if (event.pointerId !== gesture.pointerId) {
			return;
		}
		if (gesture.kind === "box") {
			this.moveBox(gesture, event);
		} else {
			this.moveToken(gesture, event);
		}
	}

	private updateHover(event: MapPointerEvent): void {
		if (event.pointerType === "touch") {
			return;
		}
		const picked = this.pickElement(event.world);
		const hoverTokenId =
			picked?.collection === "tokens"
				? picked.id
				: this.deps.elements
					? null
					: (pickTopToken(this.tokens(), this.grid.size, event.world)?.id ??
						null);
		this.hovering = this.deps.elements
			? picked !== null
			: hoverTokenId !== null;
		this.deps.engine.setHover(hoverTokenId);
	}

	private moveBox(gesture: BoxGesture, event: MapPointerEvent): void {
		if (
			!gesture.moved &&
			distance(gesture.startScreen, event.screen) <= DRAG_SLOP_MOUSE_PX
		) {
			return;
		}
		gesture.moved = true;
		this.deps.overlay.show(normalizeRect(gesture.startWorld, event.world));
	}

	private moveToken(gesture: TokenGesture, event: MapPointerEvent): void {
		if (gesture.longPressed) {
			return;
		}
		if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) {
			gesture.clickStarted = null;
		}
		if (!gesture.dragging) {
			const slop =
				gesture.pointerType === "mouse"
					? DRAG_SLOP_MOUSE_PX
					: DRAG_SLOP_TOUCH_PX;
			if (distance(gesture.startScreen, event.screen) <= slop) return;
			// 不可移动的棋子也可能发生拖动，不能把它算入双击。
			gesture.clickStarted = null;
			this.lastClick = null;
			if (!gesture.origins.some((origin) => origin.id === gesture.hitId)) {
				// 拖动被拒绝也不是点按，松手后保留混合选择。
				gesture.onTap = "none";
				return;
			}
			gesture.dragging = true;
			this.deps.engine.events.emit("token-dragging", { active: true });
			gesture.scheduler = (this.deps.createScheduler ?? buildScheduler)(
				this.deps.store,
			);
		}
		const { engine, interaction } = this.deps;
		const positions = computeDragPositions({
			origins: gesture.origins,
			primaryId: gesture.hitId,
			delta: {
				x: event.world.x - gesture.startWorld.x,
				y: event.world.y - gesture.startWorld.y,
			},
			grid: this.grid,
			// Shift 临时切换吸附
			snap: !event.shiftKey,
			canvas: engine.canvasBounds,
		});
		gesture.positions = positions;
		interaction.set(positions);
		// W3C Pointer Events 中按住左键时点按右键会通过同 pointerId 的 pointermove 携带 buttons bit 2 变化：
		// 在右键按下沿撤掉最后一个 F 路点；无路点时保持无副作用，不破坏左键拖动手势。
		if (gesture.pointerType === "mouse") {
			const rightHeld = (event.buttons & 2) !== 0;
			if (rightHeld && !gesture.rightChordDown) {
				gesture.rightChordDown = true;
				if (gesture.waypoints.length > 0) {
					gesture.waypoints.pop();
				}
			} else if (!rightHeld && gesture.rightChordDown) {
				gesture.rightChordDown = false;
			}
		}
		this.updateDragRuler(gesture, positions);
		const hidden = new Set(
			this.tokens()
				.filter((token) => token.hidden)
				.map((token) => token.id),
		);
		gesture.scheduler?.update(positions, (id) => hidden.has(id));
	}

	/**
	 * 返回当前楼层碰撞墙的四叉树索引：
	 * - 模组编辑器中 GM 保留原有自由编辑；
	 * - 有权限的团内 GM 在「无约束移动」开启时跳过墙体阻挡，关闭时将其可见的全部墙（含 hidden 墙）计入碰撞；
	 * - 非 GM（玩家/观战）与预览宿主绝不计入 hidden 墙以防客户端信息泄露，且不受开关与 Shift 影响。
	 */
	private knownWallIndex(): WallQuadtree<WallData> | null {
		const { store, settings } = this.deps;
		if (
			store.kind === "module" &&
			store.permissions.isGm &&
			store.permissions.canCreate("tokens")
		) {
			return null;
		}
		const gmInSession = canUseFreeMove(store);
		if (gmInSession && settings.freeMove) {
			return null;
		}
		const walls = store.getDocs("walls") ?? [];
		if (walls.length === 0) {
			return null;
		}
		const includeHidden = gmInSession;
		if (
			this.wallCache?.source !== walls ||
			this.wallCache.includeHidden !== includeHidden
		) {
			const known = includeHidden
				? walls
				: walls.filter((wall) => !wall.hidden);
			this.wallCache = {
				source: walls,
				includeHidden,
				index: new WallQuadtree(known),
			};
		}
		return this.wallCache.index;
	}

	/** 汇总拖动折线的全部步骤（起点、已确认路点、活动终点），并逐段检测已知墙阻挡 */
	private evaluateDragPath(
		gesture: TokenGesture,
		positions: ReadonlyMap<string, MapPoint>,
	): {
		path: TokenDragRulerPath;
		size: { width: number; height: number };
		blockedSegments: TokenDragBlockedSegment[];
		elevation: number;
		movementMode: TokenMovementMode;
	} | null {
		const primaryOrigin = gesture.origins.find(
			(candidate) => candidate.id === gesture.hitId,
		);
		const primaryPosition = positions.get(gesture.hitId);
		if (!primaryOrigin || !primaryPosition) {
			return null;
		}
		const startStep = new Map(
			gesture.origins.map((origin) => [origin.id, origin.topLeft]),
		);
		const steps: Array<ReadonlyMap<string, MapPoint>> = [
			startStep,
			...gesture.waypoints,
		];
		const lastPrimary = steps[steps.length - 1]?.get(primaryOrigin.id);
		if (
			!lastPrimary ||
			lastPrimary.x !== primaryPosition.x ||
			lastPrimary.y !== primaryPosition.y
		) {
			steps.push(positions);
		}
		if (steps.length < 2) {
			return null;
		}
		const halfWidth = primaryOrigin.size.width / 2;
		const halfHeight = primaryOrigin.size.height / 2;
		const path: MapPoint[] = steps.map((step) => {
			const topLeft = step.get(primaryOrigin.id) ?? primaryOrigin.topLeft;
			return { x: topLeft.x + halfWidth, y: topLeft.y + halfHeight };
		});
		const blockedSegments: TokenDragBlockedSegment[] = [];
		const walls = this.knownWallIndex();
		if (walls) {
			for (let index = 0; index < steps.length - 1; index += 1) {
				const primaryHit = testMovement(path[index]!, path[index + 1]!, walls);
				if (primaryHit) {
					blockedSegments.push({ index, hitPoint: primaryHit.point });
					continue;
				}
				const fromStep = steps[index]!;
				const toStep = steps[index + 1]!;
				for (const origin of gesture.origins) {
					if (origin.id === primaryOrigin.id) {
						continue;
					}
					const fromTop = fromStep.get(origin.id);
					const toTop = toStep.get(origin.id);
					if (!fromTop || !toTop) {
						continue;
					}
					const fromCenter = {
						x: fromTop.x + origin.size.width / 2,
						y: fromTop.y + origin.size.height / 2,
					};
					const toCenter = {
						x: toTop.x + origin.size.width / 2,
						y: toTop.y + origin.size.height / 2,
					};
					if (testMovement(fromCenter, toCenter, walls)) {
						blockedSegments.push({ index, hitPoint: null });
						break;
					}
				}
			}
		}
		const primaryDoc = this.tokens().find(
			(token) => token.id === primaryOrigin.id,
		);
		return {
			path: path as unknown as TokenDragRulerPath,
			size: primaryOrigin.size,
			blockedSegments,
			elevation: primaryDoc?.elevation ?? 0,
			movementMode: primaryDoc?.movementMode ?? "walk",
		};
	}

	private updateDragRuler(
		gesture: TokenGesture,
		positions: ReadonlyMap<string, MapPoint>,
	): void {
		const evaluation = this.evaluateDragPath(gesture, positions);
		if (!evaluation) {
			publishTokenDragRuler(this.deps.engine, null);
			return;
		}
		publishTokenDragRuler(this.deps.engine, {
			path: evaluation.path,
			size: evaluation.size,
			...(evaluation.blockedSegments.length > 0
				? { blockedSegments: evaluation.blockedSegments }
				: {}),
			...(evaluation.elevation !== 0
				? { elevation: evaluation.elevation }
				: {}),
			...(evaluation.movementMode !== "walk"
				? { movementMode: evaluation.movementMode }
				: {}),
		});
	}

	/**
	 * 拖动中在当前落点追加一个路点（`F` 键挂接点）。
	 * 非 GM 若当前路径存在已知墙阻挡则拒绝追加，防止借路点穿墙。
	 */
	addDragWaypoint(): boolean {
		const gesture = this.gesture;
		if (!gesture || gesture.kind !== "token" || !gesture.dragging) {
			return false;
		}
		const primaryOrigin = gesture.origins.find(
			(candidate) => candidate.id === gesture.hitId,
		);
		const currentPrimary = gesture.positions.get(gesture.hitId);
		if (!primaryOrigin || !currentPrimary) {
			return true;
		}
		const lastAnchor =
			gesture.waypoints[gesture.waypoints.length - 1]?.get(gesture.hitId) ??
			primaryOrigin.topLeft;
		if (
			currentPrimary.x === lastAnchor.x &&
			currentPrimary.y === lastAnchor.y
		) {
			return true;
		}
		if (gesture.waypoints.length >= MAX_TOKEN_MOVE_WAYPOINTS) {
			return true;
		}
		const evaluation = this.evaluateDragPath(gesture, gesture.positions);
		if (evaluation && evaluation.blockedSegments.length > 0) {
			this.updateDragRuler(gesture, gesture.positions);
			return true;
		}
		gesture.waypoints.push(new Map(gesture.positions));
		this.updateDragRuler(gesture, gesture.positions);
		return true;
	}

	/** 拖动中撤销最近一个路点（`Backspace` 键挂接点） */
	removeDragWaypoint(): boolean {
		const gesture = this.gesture;
		if (!gesture || gesture.kind !== "token" || !gesture.dragging) {
			return false;
		}
		if (gesture.waypoints.length === 0) {
			return true;
		}
		gesture.waypoints.pop();
		this.updateDragRuler(gesture, gesture.positions);
		return true;
	}

	/** 场景切换、权限变更或文档实时变化时，保证拖动草稿安全清理或同步更新墙体预览 */
	private onStoreChange(change: SceneDocStoreChange): void {
		if (change.type === "reset" && !change.levelChanged) {
			this.deps.settings.setFreeMove(false);
		} else if (change.type === "access" && !canUseFreeMove(this.deps.store)) {
			this.deps.settings.setFreeMove(false);
		}
		if (
			change.type === "reset" ||
			change.type === "access" ||
			(change.type === "docs" && change.collection === "walls")
		) {
			this.wallCache = null;
		}
		const gesture = this.gesture;
		if (!gesture) {
			return;
		}
		if (change.type === "reset") {
			this.abort();
			return;
		}
		if (gesture.kind !== "token") {
			return;
		}
		if (change.type === "docs" && change.collection === "walls") {
			if (gesture.dragging) {
				this.updateDragRuler(gesture, gesture.positions);
			}
			return;
		}
		if (
			change.type === "access" ||
			(change.type === "docs" && change.collection === "tokens")
		) {
			if (!gesture.dragging) {
				gesture.origins = this.movableOrigins(
					gesture.origins.map((origin) => origin.id),
					this.grid,
				);
				return;
			}
			const currentTokens = new Map(
				this.tokens().map((token) => [token.id, token]),
			);
			const { permissions } = this.deps.store;
			const primary = currentTokens.get(gesture.hitId);
			const primaryOrigin = gesture.origins.find(
				(origin) => origin.id === gesture.hitId,
			);
			if (
				!primary ||
				!primaryOrigin ||
				!canMoveToken(permissions, primary) ||
				primary.x !== primaryOrigin.topLeft.x ||
				primary.y !== primaryOrigin.topLeft.y
			) {
				this.abort();
				return;
			}
			const kept: DragOrigin[] = [];
			const droppedIds: string[] = [];
			for (const origin of gesture.origins) {
				const doc = currentTokens.get(origin.id);
				if (
					doc &&
					canMoveToken(permissions, doc) &&
					doc.x === origin.topLeft.x &&
					doc.y === origin.topLeft.y
				) {
					kept.push(origin);
				} else {
					droppedIds.push(origin.id);
				}
			}
			if (droppedIds.length > 0) {
				gesture.origins = kept;
				for (const id of droppedIds) {
					gesture.positions.delete(id);
					for (const step of gesture.waypoints) {
						step.delete(id);
					}
				}
				this.deps.interaction.clear(droppedIds);
			}
			this.updateDragRuler(gesture, gesture.positions);
		}
	}

	onPointerUp(event: MapPointerEvent): void {
		const gesture = this.gesture;
		if (!gesture || gesture.pointerId !== event.pointerId) return;
		// 若左键仍按住，右键松手不得提前提交或中断左键手势
		if (
			gesture.kind === "token" &&
			event.pointerType === "mouse" &&
			event.button === 2 &&
			(event.buttons & 1) !== 0
		) {
			gesture.rightChordDown = false;
			return;
		}
		this.gesture = null;
		const { engine } = this.deps;
		if (gesture.kind === "box") {
			this.deps.overlay.show(null);
			if (!gesture.moved) {
				if (!gesture.additive) {
					engine.setSelection([]);
				}
				return;
			}
			const rect = normalizeRect(gesture.startWorld, event.world);
			const boxed = tokensInRect(this.tokens(), this.grid.size, rect);
			engine.setSelection(
				mergeBoxSelection(engine.getSelection(), boxed, gesture.additive),
			);
			return;
		}
		if (gesture.longPressed) {
			return;
		}
		if (gesture.dragging) {
			publishTokenDragRuler(engine, null);
			engine.events.emit("token-dragging", { active: false });
			void this.commitDrag(gesture);
			return;
		}
		if (this.isDoubleClick(gesture, event)) {
			this.openToken(gesture.hitId, "sheet");
		} else if (engine.getSelection().includes(gesture.hitId)) {
			engine.setSelection(
				applyTapOutcome(engine.getSelection(), gesture.hitId, gesture.onTap),
			);
		}
	}

	private isDoubleClick(
		gesture: TokenGesture,
		event: MapPointerEvent,
	): boolean {
		const previous = this.lastClick;
		this.lastClick = null;
		const now = event.original?.timeStamp ?? performance.now();
		if (
			gesture.clickStarted === null ||
			!isPlainMouseClick(event) ||
			now - gesture.clickStarted > DOUBLE_CLICK_MS ||
			distance(gesture.startScreen, event.screen) > DRAG_SLOP_MOUSE_PX ||
			pickTopToken(this.tokens(), this.grid.size, event.world)?.id !==
				gesture.hitId
		)
			return false;
		if (
			previous?.id === gesture.hitId &&
			now - previous.at <= DOUBLE_CLICK_MS &&
			distance(previous.screen, event.screen) <= DRAG_SLOP_MOUSE_PX
		) {
			return true;
		}
		this.lastClick = { id: gesture.hitId, at: now, screen: event.screen };
		return false;
	}

	onPointerCancel(): void {
		this.abort();
	}

	/** 放弃进行中的手势：位置回到文档值，预览清除，框选隐藏 */
	private abort(): void {
		this.lastClick = null;
		this.rightPress = null;
		const gesture = this.gesture;
		this.gesture = null;
		if (!gesture) {
			return;
		}
		if (gesture.kind === "box") {
			this.deps.overlay.show(null);
			return;
		}
		if (gesture.dragging) {
			publishTokenDragRuler(this.deps.engine, null);
			this.deps.engine.events.emit("token-dragging", { active: false });
			this.deps.interaction.clear(gesture.origins.map((origin) => origin.id));
			gesture.scheduler?.finish();
		}
	}

	onTap(event: MapPointerEvent): void {
		const press = this.rightPress;
		this.rightPress = null;
		if (
			event.button === 2 &&
			event.pointerType === "mouse" &&
			press &&
			event.pointerId === press.pointerId &&
			distance(press.screen, event.screen) <= DRAG_SLOP_MOUSE_PX &&
			pickTopToken(this.tokens(), this.grid.size, event.world)?.id === press.id
		) {
			this.openToken(press.id, "properties");
			return;
		}
		// 空白处点按：取消选择（Shift 点按不清）
		if (
			event.button === 0 &&
			!event.shiftKey &&
			this.deps.engine.getSelection().length > 0
		) {
			this.deps.engine.setSelection([]);
		}
		if (event.button === 0 && !event.shiftKey) {
			this.deps.elements?.clear();
		}
	}

	private openToken(tokenId: string, action: "properties" | "sheet"): void {
		const { engine } = this.deps;
		engine.setSelection([tokenId]);
		engine.events.emit("token-open", { tokenId, action });
	}

	onLongPress(event: MapPointerEvent): boolean {
		const gesture = this.gesture;
		if (event.pointerType === "mouse") {
			return false;
		}
		if (gesture?.kind === "token" && !gesture.dragging) {
			gesture.longPressed = true;
			this.deps.engine.events.emit("token-menu", {
				tokenId: gesture.hitId,
				screen: event.screen,
			});
			return true;
		}
		if (!gesture || gesture.kind === "box") {
			if (gesture?.kind === "box") {
				this.abort();
			}
			this.deps.engine.events.emit("long-press", {
				world: event.world,
				screen: event.screen,
				pointerType: event.pointerType,
			});
			return true;
		}
		return false;
	}

	// ---------- 提交 ----------

	private async commitDrag(gesture: TokenGesture): Promise<void> {
		const { engine, interaction, store } = this.deps;
		const ids = gesture.origins.map((origin) => origin.id);
		const evaluation = this.evaluateDragPath(gesture, gesture.positions);
		if (evaluation && evaluation.blockedSegments.length > 0) {
			interaction.clear(ids);
			gesture.scheduler?.finish();
			engine.reportCommandError(
				new MapCommandError(
					"TOKEN_MOVEMENT_BLOCKED",
					"A wall blocks this movement",
				),
			);
			return;
		}
		const patches = this.dragPatchesFor(gesture);
		if (patches.length === 0) {
			interaction.clear(ids);
			gesture.scheduler?.finish();
			return;
		}
		try {
			await store.update("tokens", patches);
			interaction.settle(ids);
		} catch (error) {
			interaction.clear(ids);
			engine.reportCommandError(error);
		} finally {
			gesture.scheduler?.finish();
		}
	}

	private dragPatchesFor(gesture: TokenGesture): SceneDocPatch<"tokens">[] {
		const byId = new Map(this.tokens().map((token) => [token.id, token]));
		const patches: SceneDocPatch<"tokens">[] = [];
		for (const origin of gesture.origins) {
			const position = gesture.positions.get(origin.id);
			const doc = byId.get(origin.id);
			if (!doc || !position || !canMoveToken(this.deps.store.permissions, doc)) {
				continue;
			}
			const rawPath: MapPoint[] = [
				{ x: doc.x, y: doc.y },
				...gesture.waypoints
					.map((step) => step.get(origin.id))
					.filter((point): point is MapPoint => point !== undefined),
				position,
			];
			const clean = dedupeMapPoints(rawPath);
			if (clean.length < 2) {
				continue;
			}
			const intermediate = clean.slice(1, -1);
			patches.push({
				id: origin.id,
				x: position.x,
				y: position.y,
				...(intermediate.length > 0 ? { movePath: intermediate } : {}),
			});
		}
		return patches;
	}

	private patchesFor(positions: ReadonlyMap<string, MapPoint>) {
		const byId = new Map(this.tokens().map((token) => [token.id, token]));
		const patches: Array<{ id: string; x: number; y: number }> = [];
		for (const [id, position] of positions) {
			const doc = byId.get(id);
			if (doc && (doc.x !== position.x || doc.y !== position.y)) {
				patches.push({ id, x: position.x, y: position.y });
			}
		}
		return patches;
	}

	// ---------- 键盘 ----------

	onKeyDown(event: KeyboardEvent): boolean {
		if (isComposingKey(event)) {
			return false;
		}
		this.lastClick = null;
		if (this.gesture?.kind === "token") this.gesture.clickStarted = null;
		const { engine } = this.deps;
		if (event.key === "Escape") {
			if (this.gesture) {
				this.abort();
			} else {
				engine.setSelection([]);
			}
			return true;
		}
		if (this.gesture?.kind === "token" && this.gesture.dragging) {
			const resolveAction =
				this.deps.resolveMovePathKeyAction ?? matchMovePathKeyAction;
			const action = resolveAction(event);
			if (action === "add-waypoint") {
				return this.addDragWaypoint();
			}
			if (action === "remove-waypoint") {
				return this.removeDragWaypoint();
			}
			if (event.key === "Delete" || event.key === "Backspace") {
				return true;
			}
			return false;
		}
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
			engine.setSelection(this.tokens().map((token) => token.id));
			return true;
		}
		if (event.ctrlKey || event.metaKey || event.altKey) {
			return false;
		}
		const direction = ARROW_KEY_DIRECTIONS[event.key];
		if (direction) {
			return this.nudge(direction);
		}
		if (event.key === "Delete" || event.key === "Backspace") {
			return this.requestDelete();
		}
		if (
			matchesKeybinding(event, getMapKeybindings().toggleTarget, {
				allowShift: true,
			})
		) {
			return this.toggleTargets(event.shiftKey);
		}
		return false;
	}

	private nudge(direction: (typeof ARROW_KEY_DIRECTIONS)[string]): boolean {
		const { engine, interaction, store } = this.deps;
		const selection = engine.getSelection();
		if (selection.length === 0 || this.gesture) {
			return false;
		}
		const grid = this.grid;
		const origins = this.movableOrigins(selection, grid);
		if (origins.length === 0) {
			return true;
		}
		const positions = new Map<string, MapPoint>();
		for (const origin of origins) {
			positions.set(
				origin.id,
				clampTopLeft(
					nudgeTopLeft(grid, origin.topLeft, origin.size, direction),
					origin.size,
					engine.canvasBounds,
				),
			);
		}
		interaction.set(positions);
		const patches = this.patchesFor(positions);
		const ids = origins.map((origin) => origin.id);
		if (patches.length === 0) {
			interaction.clear(ids);
			return true;
		}
		void store.update("tokens", patches).then(
			() => interaction.settle(ids),
			(error: unknown) => {
				interaction.clear(ids);
				engine.reportCommandError(error);
			},
		);
		return true;
	}

	private requestDelete(): boolean {
		const { engine, store } = this.deps;
		const deletable = filterTokens(
			this.tokens(),
			engine.getSelection(),
			(token) => canDeleteToken(store.permissions, token),
		);
		if (deletable.length === 0) {
			return false;
		}
		engine.events.emit("delete-request", { ids: deletable.map((t) => t.id) });
		return true;
	}

	/**
	 * `T`：对悬停的 token（没有悬停则对选中的 token）切换目标。
	 * 单个 token 默认替换目标集合（单选目标），Shift+T 追加 / 取消；多个选中按追加处理。
	 */
	private toggleTargets(additive: boolean): boolean {
		const { engine } = this.deps;
		const hover = engine.getHover();
		const visible = new Set(this.tokens().map(({ id }) => id));
		const ids = (hover !== null ? [hover] : engine.getSelection()).filter(
			(id) => visible.has(id),
		);
		if (ids.length === 0) {
			return false;
		}
		if (ids.length === 1 && ids[0] !== undefined) {
			engine.toggleTarget(ids[0], !additive);
			return true;
		}
		const targets = new Set(engine.getTargets());
		const allTargeted = ids.every((id) => targets.has(id));
		engine.setTargets(
			allTargeted
				? engine.getTargets().filter((id) => !ids.includes(id))
				: [...new Set([...engine.getTargets(), ...ids])],
		);
		return true;
	}
}
