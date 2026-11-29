import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";

export const GM_CORE_WINDOW_IDS = [
	"stage",
	"phase",
	"queue",
	"roster",
	"bgm",
	"chat",
] as const;

export type GmCoreWindowId = (typeof GM_CORE_WINDOW_IDS)[number];
export type GmFloatingWindowId = GmCoreWindowId | "tool";

export interface GmFloatingRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface GmFloatingWindowState extends GmFloatingRect {
	collapsed: boolean;
	orbX: number;
	orbY: number;
	zIndex: number;
	customPositioned: boolean;
}

export type GmFloatingLayoutMap = Record<
	GmFloatingWindowId,
	GmFloatingWindowState
>;

export interface ViewportSize {
	width: number;
	height: number;
}

export const GM_FLOAT_MARGIN = 20;
export const GM_FLOAT_TOP_SAFE = 96;
export const GM_FLOAT_TOP_SAFE_STACKED = 156;
export const GM_FLOAT_GAP = 12;
export const GM_ORB_SIZE = 44;
export const GM_ORB_STEP = 56;
export const GM_SNAP_DISTANCE = 18;
export const GM_LG_MEDIA_QUERY = "(min-width: 1024px)";
export const GM_FLOAT_STORAGE_KEY = "cogm:gm-floating-layout:v1";

const GM_LEFT_CORE_IDS = ["stage", "phase", "queue", "roster", "bgm"] as const;
const DEFAULT_VIEWPORT: ViewportSize = { width: 1440, height: 900 };

function viewportHalf(vp: ViewportSize): number {
	return Math.round(vp.width * 0.45);
}

export function readDynamicTopSafe(): number {
	if (typeof document !== "undefined") {
		if (document.querySelector('[data-dock-stacked="true"]')) {
			return GM_FLOAT_TOP_SAFE_STACKED;
		}
	}
	return GM_FLOAT_TOP_SAFE;
}

export function clampNumber(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export function getViewportSize(): ViewportSize {
	if (typeof window === "undefined") {
		return DEFAULT_VIEWPORT;
	}
	return {
		width: Math.max(320, window.innerWidth || DEFAULT_VIEWPORT.width),
		height: Math.max(480, window.innerHeight || DEFAULT_VIEWPORT.height),
	};
}

export function clampWindowRect(
	rect: GmFloatingRect,
	viewport: ViewportSize,
	minW = 248,
	minH = 120,
	topSafe = GM_FLOAT_TOP_SAFE,
): GmFloatingRect {
	const maxW = Math.max(minW, viewport.width - GM_FLOAT_MARGIN * 2);
	const maxH = Math.max(minH, viewport.height - topSafe - GM_FLOAT_MARGIN);
	const w = Math.round(clampNumber(rect.w, minW, maxW));
	const h = Math.round(clampNumber(rect.h, minH, maxH));
	const maxX = Math.max(GM_FLOAT_MARGIN, viewport.width - w - GM_FLOAT_MARGIN);
	const maxY = Math.max(topSafe, viewport.height - h - GM_FLOAT_MARGIN);
	return {
		x: Math.round(clampNumber(rect.x, GM_FLOAT_MARGIN, maxX)),
		y: Math.round(clampNumber(rect.y, topSafe, maxY)),
		w,
		h,
	};
}

export function clampOrbPosition(
	orbX: number,
	orbY: number,
	viewport: ViewportSize,
	topSafe = GM_FLOAT_TOP_SAFE,
): { orbX: number; orbY: number } {
	const maxX = Math.max(
		GM_FLOAT_MARGIN,
		viewport.width - GM_ORB_SIZE - GM_FLOAT_MARGIN,
	);
	const maxY = Math.max(
		topSafe,
		viewport.height - GM_ORB_SIZE - GM_FLOAT_MARGIN,
	);
	return {
		orbX: Math.round(clampNumber(orbX, GM_FLOAT_MARGIN, maxX)),
		orbY: Math.round(clampNumber(orbY, topSafe, maxY)),
	};
}

export function snapWindowHorizontal(
	x: number,
	width: number,
	viewportWidth: number,
): { x: number; snappedEdge: "left" | "right" | null } {
	if (Math.abs(x - GM_FLOAT_MARGIN) <= GM_SNAP_DISTANCE) {
		return { x: GM_FLOAT_MARGIN, snappedEdge: "left" };
	}
	const rightEdge = viewportWidth - GM_FLOAT_MARGIN - width;
	if (Math.abs(x - rightEdge) <= GM_SNAP_DISTANCE) {
		return { x: Math.max(GM_FLOAT_MARGIN, rightEdge), snappedEdge: "right" };
	}
	return { x, snappedEdge: null };
}

export function computeDefaultToolRect(
	viewport: ViewportSize,
	wide = false,
	topSafe = GM_FLOAT_TOP_SAFE,
	occupiedLeftRight = 0,
): GmFloatingRect {
	const targetW = wide
		? Math.min(820, viewport.width - GM_FLOAT_MARGIN * 2)
		: Math.min(352, viewport.width - GM_FLOAT_MARGIN * 2);
	const targetH = wide
		? Math.min(600, viewport.height - topSafe - GM_FLOAT_MARGIN * 2)
		: Math.min(424, viewport.height - topSafe - GM_FLOAT_MARGIN * 2);
	// Compact tools dock beside the left orb rail (or clear of any expanded left-rail window)
	// so neither active telemetry nor the central stage focal point is obstructed;
	// wide multi-column tools (audio / characters / handouts) open centered.
	const leftAnchor =
		occupiedLeftRight > 0
			? occupiedLeftRight + GM_FLOAT_GAP
			: GM_FLOAT_MARGIN + GM_ORB_SIZE + 16;
	const defaultX = wide
		? Math.round((viewport.width - targetW) / 2)
		: leftAnchor;
	return clampWindowRect(
		{
			x: defaultX,
			y: topSafe,
			w: targetW,
			h: targetH,
		},
		viewport,
		320,
		220,
		topSafe,
	);
}

/**
 * Computes the Scheme B default posture ("极简圆钮剧场台"):
 * - All six core instruments start collapsed as 44px circular aperture orbs along the outer 20px edges
 * - Expanded default geometry keeps strict uniform 12px gutters and generous top HUD clearance
 */
export function computeDefaultFloatingLayout(
	viewport: ViewportSize,
	topSafe = GM_FLOAT_TOP_SAFE,
): GmFloatingLayoutMap {
	const leftW = Math.round(clampNumber(viewport.width * 0.188, 252, 274));
	const stageW = Math.round(clampNumber(viewport.width * 0.186, 256, 272));
	const stageH = Math.round(
		clampNumber(viewport.height - topSafe - 256, 400, 488),
	);
	const rightW = 272;
	const rightX = Math.max(
		GM_FLOAT_MARGIN,
		viewport.width - rightW - GM_FLOAT_MARGIN,
	);

	const phaseH = 112;
	const queueH = 92;
	const bgmH = 164;
	// Snap roster height to exact integer 66px rows (66*N + 6*(N-1) + 38 header + 20 pad = 72*N + 52)
	const availableLeft =
		viewport.height -
		topSafe -
		GM_FLOAT_MARGIN -
		phaseH -
		queueH -
		bgmH -
		GM_FLOAT_GAP * 3;
	const maxRows = Math.max(
		2,
		Math.min(5, Math.floor((availableLeft - 52) / 72)),
	);
	const rosterH = maxRows * 72 + 52;
	const bgmY = topSafe + phaseH + queueH + rosterH + GM_FLOAT_GAP * 3;

	const chatH = Math.round(
		clampNumber(viewport.height - topSafe - 56, 420, 744),
	);
	const toolRect = computeDefaultToolRect(viewport, false, topSafe);
	const rightOrbX = Math.max(
		GM_FLOAT_MARGIN,
		viewport.width - GM_FLOAT_MARGIN - GM_ORB_SIZE,
	);

	return {
		stage: {
			x: GM_FLOAT_MARGIN,
			y: topSafe,
			w: stageW,
			h: stageH,
			collapsed: true,
			orbX: GM_FLOAT_MARGIN,
			orbY: topSafe,
			zIndex: 1,
			customPositioned: false,
		},
		phase: {
			x: GM_FLOAT_MARGIN,
			y: topSafe,
			w: leftW,
			h: phaseH,
			collapsed: true,
			orbX: GM_FLOAT_MARGIN,
			orbY: topSafe + GM_ORB_STEP,
			zIndex: 1,
			customPositioned: false,
		},
		queue: {
			x: GM_FLOAT_MARGIN,
			y: topSafe + phaseH + GM_FLOAT_GAP,
			w: leftW,
			h: queueH,
			collapsed: true,
			orbX: GM_FLOAT_MARGIN,
			orbY: topSafe + GM_ORB_STEP * 2,
			zIndex: 2,
			customPositioned: false,
		},
		roster: {
			x: GM_FLOAT_MARGIN,
			y: topSafe + phaseH + queueH + GM_FLOAT_GAP * 2,
			w: leftW,
			h: rosterH,
			collapsed: true,
			orbX: GM_FLOAT_MARGIN,
			orbY: topSafe + GM_ORB_STEP * 3,
			zIndex: 3,
			customPositioned: false,
		},
		bgm: {
			x: GM_FLOAT_MARGIN,
			y: Math.max(topSafe, bgmY),
			w: leftW,
			h: bgmH,
			collapsed: true,
			orbX: GM_FLOAT_MARGIN,
			orbY: topSafe + GM_ORB_STEP * 4,
			zIndex: 4,
			customPositioned: false,
		},
		chat: {
			x: rightX,
			y: topSafe,
			w: rightW,
			h: chatH,
			collapsed: true,
			orbX: rightOrbX,
			orbY: topSafe,
			zIndex: 5,
			customPositioned: false,
		},
		tool: {
			...toolRect,
			collapsed: false,
			orbX: Math.round((viewport.width - GM_ORB_SIZE) / 2),
			orbY: topSafe + 4,
			zIndex: 6,
			customPositioned: false,
		},
	};
}

function reflowUntouchedLeftColumn(
	layout: GmFloatingLayoutMap,
	viewport: ViewportSize,
	topSafe: number,
): GmFloatingLayoutMap {
	const next: GmFloatingLayoutMap = { ...layout };
	const defaults = computeDefaultFloatingLayout(viewport, topSafe);
	const untouched = GM_LEFT_CORE_IDS.filter(
		(id) => !layout[id].customPositioned,
	);
	const open = untouched.filter((id) => !layout[id].collapsed);
	const collapsedCount = untouched.length - open.length;
	const bottom = viewport.height - GM_FLOAT_MARGIN;
	const minimum = { stage: 220, phase: 108, queue: 88, roster: 120, bgm: 96 };
	const preferredHeight = open.reduce((sum, id) => sum + defaults[id].h, 0);
	const minimumHeight = open.reduce(
		(sum, id) => sum + Math.min(minimum[id], defaults[id].h),
		0,
	);
	const railHeight = Math.max(0, bottom - topSafe);
	const available = Math.max(
		0,
		railHeight -
			collapsedCount * GM_ORB_STEP -
			GM_FLOAT_GAP * Math.max(0, open.length - 1),
	);
	const occupied: GmFloatingRect[] = GM_LEFT_CORE_IDS.filter(
		(id) => layout[id].customPositioned,
	).map((id) => {
		const item = layout[id];
		return item.collapsed
			? { x: item.orbX, y: item.orbY, w: GM_ORB_SIZE, h: GM_ORB_SIZE }
			: item;
	});

	const overlapsHorizontally = (x: number, w: number, rect: GmFloatingRect) =>
		x < rect.x + rect.w + GM_FLOAT_GAP && x + w > rect.x - GM_FLOAT_GAP;
	const findClearY = (x: number, y: number, w: number, h: number) => {
		while (y + h <= bottom) {
			const obstacle = occupied.find(
				(rect) =>
					overlapsHorizontally(x, w, rect) &&
					y < rect.y + rect.h + GM_FLOAT_GAP &&
					y + h > rect.y - GM_FLOAT_GAP,
			);
			if (!obstacle) break;
			y = obstacle.y + obstacle.h + GM_FLOAT_GAP;
		}
		return y;
	};

	let cursorY = topSafe;
	let orbColX = GM_FLOAT_MARGIN;
	const maxOrbX = Math.max(
		GM_FLOAT_MARGIN,
		viewport.width - GM_FLOAT_MARGIN - GM_ORB_SIZE,
	);
	for (const id of untouched) {
		const item = next[id];
		if (item.collapsed) {
			cursorY = findClearY(orbColX, cursorY, GM_ORB_SIZE, GM_ORB_SIZE);
			while (cursorY + GM_ORB_SIZE > bottom && orbColX < maxOrbX) {
				orbColX = Math.min(orbColX + GM_ORB_STEP, maxOrbX);
				cursorY = findClearY(orbColX, topSafe, GM_ORB_SIZE, GM_ORB_SIZE);
			}
			const orb = clampOrbPosition(orbColX, cursorY, viewport, topSafe);
			next[id] = { ...item, ...orb };
			occupied.push({
				x: orb.orbX,
				y: orb.orbY,
				w: GM_ORB_SIZE,
				h: GM_ORB_SIZE,
			});
			cursorY = orb.orbY + GM_ORB_SIZE + GM_FLOAT_GAP;
			continue;
		}

		const { x, w } = defaults[id];
		const preferred = defaults[id].h;
		const min = Math.min(minimum[id], preferred);
		let h =
			preferredHeight <= available
				? preferred
				: available >= minimumHeight
					? Math.floor(
							min +
								((preferred - min) * (available - minimumHeight)) /
									Math.max(1, preferredHeight - minimumHeight),
						)
					: Math.floor((min * available) / Math.max(1, minimumHeight));
		let y = findClearY(x, cursorY, w, h);
		if (y + h > bottom) {
			// A custom item or wrapped orb can consume the remaining space in the rail.
			// Fit into a free interval before clamping against the viewport edge.
			const blockers = occupied
				.filter((rect) => overlapsHorizontally(x, w, rect))
				.sort((a, b) => a.y - b.y);
			let gapStart = topSafe;
			let gapY = topSafe;
			let gapHeight = 0;
			for (const rect of blockers) {
				const height = Math.min(bottom, rect.y - GM_FLOAT_GAP) - gapStart;
				if (height >= gapHeight) {
					gapY = gapStart;
					gapHeight = height;
				}
				gapStart = Math.max(gapStart, rect.y + rect.h + GM_FLOAT_GAP);
			}
			if (bottom - gapStart >= gapHeight) {
				gapY = gapStart;
				gapHeight = bottom - gapStart;
			}
			if (gapHeight > 0) {
				h = Math.min(h, gapHeight);
				y = gapY + gapHeight - h;
			}
		}
		y = clampNumber(y, topSafe, Math.max(topSafe, bottom - h));
		const rect = { x, y, w, h };
		next[id] = { ...item, ...rect };
		occupied.push(rect);
		cursorY = y + h + GM_FLOAT_GAP;
	}
	return next;
}

export function clampLayoutToViewport(
	layout: GmFloatingLayoutMap,
	viewport: ViewportSize,
	topSafe = GM_FLOAT_TOP_SAFE,
): GmFloatingLayoutMap {
	const defaults = computeDefaultFloatingLayout(viewport, topSafe);
	const next = {} as GmFloatingLayoutMap;
	for (const id of [...GM_CORE_WINDOW_IDS, "tool"] as GmFloatingWindowId[]) {
		const item = layout[id];
		if (id === "chat" && !item.customPositioned) {
			next[id] = {
				...defaults.chat,
				collapsed: item.collapsed,
				zIndex: item.zIndex,
			};
			continue;
		}
		const minH = id === "phase" ? 96 : 120;
		const minW = id === "tool" ? 320 : 244;
		const rect = clampWindowRect(item, viewport, minW, minH, topSafe);
		const orb = clampOrbPosition(item.orbX, item.orbY, viewport, topSafe);
		next[id] = { ...item, ...rect, ...orb };
	}
	return reflowUntouchedLeftColumn(next, viewport, topSafe);
}

interface PersistedFloatingPayload {
	version: 1;
	dirty: boolean;
	windows: Partial<
		Record<
			GmCoreWindowId,
			Pick<
				GmFloatingWindowState,
				| "x"
				| "y"
				| "w"
				| "h"
				| "collapsed"
				| "orbX"
				| "orbY"
				| "customPositioned"
			>
		>
	>;
}

function isFiniteNum(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value);
}

export function loadPersistedFloatingLayout(
	viewport: ViewportSize,
	storage: Pick<Storage, "getItem"> | null = typeof window !== "undefined"
		? window.localStorage
		: null,
): { layout: GmFloatingLayoutMap; dirty: boolean } {
	const defaults = computeDefaultFloatingLayout(viewport);
	if (!storage) {
		return { layout: defaults, dirty: false };
	}
	try {
		const raw = storage.getItem(GM_FLOAT_STORAGE_KEY);
		if (!raw) {
			return { layout: defaults, dirty: false };
		}
		const parsed = JSON.parse(raw) as Partial<PersistedFloatingPayload>;
		if (parsed.version !== 1 || !parsed.windows) {
			return { layout: defaults, dirty: false };
		}
		const merged: GmFloatingLayoutMap = { ...defaults };
		for (const id of GM_CORE_WINDOW_IDS) {
			const saved = parsed.windows[id];
			if (!saved) continue;
			if (
				isFiniteNum(saved.x) &&
				isFiniteNum(saved.y) &&
				isFiniteNum(saved.w) &&
				isFiniteNum(saved.h) &&
				isFiniteNum(saved.orbX) &&
				isFiniteNum(saved.orbY) &&
				typeof saved.collapsed === "boolean"
			) {
				merged[id] = {
					...defaults[id],
					x: saved.x,
					y: saved.y,
					w: saved.w,
					h: saved.h,
					collapsed: saved.collapsed,
					orbX: saved.orbX,
					orbY: saved.orbY,
					customPositioned: Boolean(saved.customPositioned),
				};
			}
		}
		return {
			layout: clampLayoutToViewport(merged, viewport),
			dirty: Boolean(parsed.dirty),
		};
	} catch {
		return { layout: defaults, dirty: false };
	}
}

export function savePersistedFloatingLayout(
	layout: GmFloatingLayoutMap,
	dirty: boolean,
	storage: Pick<Storage, "setItem" | "removeItem"> | null = typeof window !==
	"undefined"
		? window.localStorage
		: null,
): void {
	if (!storage) return;
	try {
		if (!dirty) {
			storage.removeItem(GM_FLOAT_STORAGE_KEY);
			return;
		}
		const windows: PersistedFloatingPayload["windows"] = {};
		for (const id of GM_CORE_WINDOW_IDS) {
			const w = layout[id];
			windows[id] = {
				x: w.x,
				y: w.y,
				w: w.w,
				h: w.h,
				collapsed: w.collapsed,
				orbX: w.orbX,
				orbY: w.orbY,
				customPositioned: w.customPositioned,
			};
		}
		const payload: PersistedFloatingPayload = {
			version: 1,
			dirty: true,
			windows,
		};
		storage.setItem(GM_FLOAT_STORAGE_KEY, JSON.stringify(payload));
	} catch {
		// Ignore quota / privacy mode storage errors
	}
}

export interface GmFloatingContextValue {
	isDesktop: boolean;
	portalHost: HTMLDivElement | null;
	layout: GmFloatingLayoutMap;
	focusedId: GmFloatingWindowId | null;
	snapEdge: "left" | "right" | null;
	animating: boolean;
	anyCoreOpen: boolean;
	isDirty: boolean;
	focusWindow: (id: GmFloatingWindowId) => void;
	moveWindow: (
		id: GmFloatingWindowId,
		x: number,
		y: number,
		snap?: boolean,
	) => void;
	endDrag: () => void;
	resizeWindow: (id: GmFloatingWindowId, w: number, h: number) => void;
	collapseToOrb: (id: GmFloatingWindowId) => void;
	moveOrb: (id: GmFloatingWindowId, orbX: number, orbY: number) => void;
	expandFromOrb: (id: GmFloatingWindowId) => void;
	prepareToolWindow: (wide: boolean) => void;
	toggleAllCore: () => void;
	resetToDefault: () => void;
}

const GmFloatingContext = createContext<GmFloatingContextValue | null>(null);

function readIsDesktop(): boolean {
	if (typeof window === "undefined") {
		return false;
	}
	if (typeof window.matchMedia === "function") {
		return window.matchMedia(GM_LG_MEDIA_QUERY).matches;
	}
	return window.innerWidth >= 1024;
}

export function GmFloatingProvider({
	children,
	onResetExtra,
	hasActiveTool = false,
	hiddenForPreview = false,
}: {
	children: ReactNode;
	onResetExtra?: () => void;
	hasActiveTool?: boolean;
	hiddenForPreview?: boolean;
}) {
	const [isDesktop, setIsDesktop] = useState<boolean>(readIsDesktop);
	const [portalHost, setPortalHost] = useState<HTMLDivElement | null>(null);
	const initial = useMemo(
		() => loadPersistedFloatingLayout(getViewportSize()),
		[],
	);
	const [layout, setLayout] = useState<GmFloatingLayoutMap>(initial.layout);
	const [dirty, setDirty] = useState<boolean>(initial.dirty);
	const [focusedId, setFocusedId] = useState<GmFloatingWindowId | null>(null);
	const [snapEdge, setSnapEdge] = useState<"left" | "right" | null>(null);
	const [animating, setAnimating] = useState<boolean>(false);
	const zCounterRef = useRef<number>(10);
	const animTimerRef = useRef<number | null>(null);

	const triggerAnimation = useCallback(() => {
		setAnimating(true);
		if (animTimerRef.current !== null && typeof window !== "undefined") {
			window.clearTimeout(animTimerRef.current);
		}
		if (typeof window !== "undefined") {
			animTimerRef.current = window.setTimeout(() => {
				setAnimating(false);
				animTimerRef.current = null;
			}, 420);
		}
	}, []);

	useEffect(() => {
		return () => {
			if (animTimerRef.current !== null && typeof window !== "undefined") {
				window.clearTimeout(animTimerRef.current);
			}
		};
	}, []);

	useEffect(() => {
		if (typeof window === "undefined") return;
		const mq =
			typeof window.matchMedia === "function"
				? window.matchMedia(GM_LG_MEDIA_QUERY)
				: null;
		const syncViewport = () => {
			setIsDesktop(mq ? mq.matches : window.innerWidth >= 1024);
			setLayout((current) =>
				clampLayoutToViewport(current, getViewportSize(), readDynamicTopSafe()),
			);
		};
		mq?.addEventListener("change", syncViewport);
		window.addEventListener("resize", syncViewport);
		return () => {
			mq?.removeEventListener("change", syncViewport);
			window.removeEventListener("resize", syncViewport);
		};
	}, []);

	useEffect(() => {
		savePersistedFloatingLayout(layout, dirty);
	}, [dirty, layout]);

	const nextZ = useCallback(() => {
		zCounterRef.current += 1;
		return zCounterRef.current;
	}, []);

	const focusWindow = useCallback(
		(id: GmFloatingWindowId) => {
			const z = nextZ();
			setFocusedId(id);
			setLayout((current) => ({
				...current,
				[id]: { ...current[id], zIndex: z },
			}));
		},
		[nextZ],
	);

	const moveWindow = useCallback(
		(id: GmFloatingWindowId, rawX: number, rawY: number, snap = true) => {
			const vp = getViewportSize();
			setAnimating(false);
			setLayout((current) => {
				const item = current[id];
				const horizontal = snap
					? snapWindowHorizontal(rawX, item.w, vp.width)
					: { x: rawX, snappedEdge: null };
				setSnapEdge(horizontal.snappedEdge);
				const clamped = clampWindowRect(
					{ x: horizontal.x, y: rawY, w: item.w, h: item.h },
					vp,
					id === "tool" ? 320 : 244,
					120,
				);
				return {
					...current,
					[id]: {
						...item,
						...clamped,
						customPositioned: true,
					},
				};
			});
			setDirty(true);
		},
		[],
	);

	const endDrag = useCallback(() => {
		setSnapEdge(null);
		const viewport = getViewportSize();
		const topSafe = readDynamicTopSafe();
		setLayout((current) =>
			reflowUntouchedLeftColumn(current, viewport, topSafe),
		);
	}, []);

	const resizeWindow = useCallback(
		(id: GmFloatingWindowId, rawW: number, rawH: number) => {
			const vp = getViewportSize();
			setAnimating(false);
			setLayout((current) => {
				const item = current[id];
				const maxW =
					id === "tool"
						? Math.min(980, vp.width - GM_FLOAT_MARGIN * 2)
						: Math.min(620, vp.width - GM_FLOAT_MARGIN * 2);
				const clamped = clampWindowRect(
					{
						x: item.x,
						y: item.y,
						w: clampNumber(rawW, id === "tool" ? 320 : 248, maxW),
						h: clampNumber(
							rawH,
							160,
							vp.height - GM_FLOAT_TOP_SAFE - GM_FLOAT_MARGIN,
						),
					},
					vp,
					id === "tool" ? 320 : 248,
					160,
				);
				return {
					...current,
					[id]: { ...item, ...clamped, customPositioned: true },
				};
			});
			setDirty(true);
		},
		[],
	);

	const collapseToOrb = useCallback(
		(id: GmFloatingWindowId) => {
			const vp = getViewportSize();
			const topSafe = readDynamicTopSafe();
			triggerAnimation();
			setLayout((current) => {
				const item = current[id];
				// In-place collapse (User choice A2): fold into a draggable circular orb at the window's near corner!
				const rawOrbX =
					item.x + item.w / 2 > vp.width / 2
						? item.x + item.w - GM_ORB_SIZE
						: item.x;
				const rawOrbY = item.y;
				const orb = clampOrbPosition(rawOrbX, rawOrbY, vp, topSafe);
				const updated: GmFloatingLayoutMap = {
					...current,
					[id]: {
						...item,
						...orb,
						collapsed: true,
					},
				};
				return reflowUntouchedLeftColumn(updated, vp, topSafe);
			});
			setDirty(true);
		},
		[triggerAnimation],
	);

	const moveOrb = useCallback(
		(id: GmFloatingWindowId, rawOrbX: number, rawOrbY: number) => {
			const vp = getViewportSize();
			setAnimating(false);
			const orb = clampOrbPosition(rawOrbX, rawOrbY, vp);
			setLayout((current) => ({
				...current,
				[id]: {
					...current[id],
					...orb,
					customPositioned: true,
				},
			}));
			setDirty(true);
		},
		[],
	);

	const expandFromOrb = useCallback(
		(id: GmFloatingWindowId) => {
			const vp = getViewportSize();
			const topSafe = readDynamicTopSafe();
			const z = nextZ();
			triggerAnimation();
			setFocusedId(id);
			setLayout((current) => {
				const item = current[id];
				const defaults = computeDefaultFloatingLayout(vp, topSafe);
				const targetX = item.customPositioned
					? item.orbX + GM_ORB_SIZE / 2 > vp.width / 2
						? item.orbX + GM_ORB_SIZE - item.w
						: item.orbX
					: defaults[id].x;
				const targetY = item.customPositioned ? item.orbY : defaults[id].y;
				const rect = clampWindowRect(
					{ x: targetX, y: targetY, w: item.w, h: item.h },
					vp,
					id === "tool" ? 320 : 244,
					96,
					topSafe,
				);
				const updated: GmFloatingLayoutMap = {
					...current,
					[id]: {
						...item,
						...rect,
						collapsed: false,
						zIndex: z,
					},
				};
				return reflowUntouchedLeftColumn(updated, vp, topSafe);
			});
			setDirty(true);
		},
		[nextZ, triggerAnimation],
	);

	const prepareToolWindow = useCallback(
		(wide: boolean) => {
			const vp = getViewportSize();
			const topSafe = readDynamicTopSafe();
			const z = nextZ();
			setFocusedId("tool");
			setLayout((current) => {
				const tool = current.tool;
				let occupiedLeftRight = 0;
				for (const id of GM_LEFT_CORE_IDS) {
					const win = current[id];
					if (!win.collapsed && win.x < viewportHalf(vp)) {
						occupiedLeftRight = Math.max(occupiedLeftRight, win.x + win.w);
					}
				}
				const nextRect = tool.customPositioned
					? clampWindowRect(tool, vp, 320, 220, topSafe)
					: computeDefaultToolRect(vp, wide, topSafe, occupiedLeftRight);
				return {
					...current,
					tool: {
						...tool,
						...nextRect,
						collapsed: false,
						zIndex: z,
					},
				};
			});
		},
		[nextZ],
	);

	const toggleAllCore = useCallback(() => {
		const vp = getViewportSize();
		const topSafe = readDynamicTopSafe();
		const defaults = computeDefaultFloatingLayout(vp, topSafe);
		triggerAnimation();
		setLayout((current) => {
			const anyOpen = GM_CORE_WINDOW_IDS.some((id) => !current[id].collapsed);
			const next: GmFloatingLayoutMap = { ...current };
			if (anyOpen) {
				// Return core orbs to the perimeter.
				for (const id of GM_CORE_WINDOW_IDS) {
					next[id] = {
						...current[id],
						collapsed: true,
						orbX: defaults[id].orbX,
						orbY: defaults[id].orbY,
						customPositioned: false,
					};
				}
			} else {
				// Fit all core windows into the two perimeter wings.
				for (const id of GM_CORE_WINDOW_IDS) {
					next[id] = {
						...defaults[id],
						collapsed: false,
						zIndex: nextZ(),
					};
				}
			}
			return reflowUntouchedLeftColumn(next, vp, topSafe);
		});
		setDirty(true);
	}, [nextZ, triggerAnimation]);

	const resetToDefault = useCallback(() => {
		const vp = getViewportSize();
		const topSafe = readDynamicTopSafe();
		triggerAnimation();
		setLayout(computeDefaultFloatingLayout(vp, topSafe));
		setDirty(false);
		setFocusedId(null);
		setSnapEdge(null);
		onResetExtra?.();
	}, [onResetExtra, triggerAnimation]);

	const anyCoreOpen = useMemo(
		() => GM_CORE_WINDOW_IDS.some((id) => !layout[id].collapsed),
		[layout],
	);

	const isDirty = dirty || anyCoreOpen || hasActiveTool;

	const value = useMemo<GmFloatingContextValue>(
		() => ({
			isDesktop,
			portalHost,
			layout,
			focusedId,
			snapEdge,
			animating,
			anyCoreOpen,
			isDirty,
			focusWindow,
			moveWindow,
			endDrag,
			resizeWindow,
			collapseToOrb,
			moveOrb,
			expandFromOrb,
			prepareToolWindow,
			toggleAllCore,
			resetToDefault,
		}),
		[
			animating,
			anyCoreOpen,
			collapseToOrb,
			endDrag,
			expandFromOrb,
			focusWindow,
			focusedId,
			isDesktop,
			isDirty,
			layout,
			moveOrb,
			moveWindow,
			portalHost,
			prepareToolWindow,
			resetToDefault,
			resizeWindow,
			snapEdge,
			toggleAllCore,
		],
	);

	return (
		<GmFloatingContext.Provider value={value}>
			{children}
			{/* Dedicated isolated stacking layer at z-[25] so floating windows stay above the stage (z-0)
			    but never overlap top HUD (z-30), tool dock (z-40), or Radix popovers/dialogs (z-50). */}
			<div
				ref={setPortalHost}
				data-gm-floating-layer=""
				hidden={hiddenForPreview}
				className={
					hiddenForPreview
						? "hidden"
						: "pointer-events-none fixed inset-0 z-[25] isolate hidden lg:block"
				}
			/>
		</GmFloatingContext.Provider>
	);
}

export function useOptionalGmFloating(): GmFloatingContextValue | null {
	return useContext(GmFloatingContext);
}

export function useGmFloating(): GmFloatingContextValue {
	const context = useContext(GmFloatingContext);
	if (!context) {
		throw new Error("useGmFloating must be used inside GmFloatingProvider");
	}
	return context;
}
