import { describe, expect, test } from "bun:test";
import { createGrid, type GridType, type MapGrid } from "@cogm/shared";
import {
	applyTapOutcome,
	mergeBoxSelection,
	selectOnPress,
} from "../src/features/map/tokens/selection-math";
import {
	hitTestToken,
	normalizeRect,
	pickTopToken,
	tokenCenter,
	type TokenDoc,
	tokenBounds,
	tokensInRect,
} from "../src/features/map/tokens/token-geometry";
import {
	clampTopLeft,
	nudgeTopLeft,
	snapTokenTopLeft,
} from "../src/features/map/tokens/token-snap";
import {
	computeDragPositions,
	DragPreviewScheduler,
	type DragOrigin,
} from "../src/features/map/tokens/token-drag";
import {
	OVERRIDE_SETTLE_MS,
	TokenInteraction,
} from "../src/features/map/tokens/token-interaction";

function grid(type: GridType = "square", size = 100): MapGrid {
	return createGrid({ type, size, distance: 5, units: "ft", offsetX: 0, offsetY: 0 });
}

function token(overrides: Partial<TokenDoc> & { id: string }): TokenDoc {
	return {
		sort: 0,
		hidden: false,
		createdBy: null,
		x: 0,
		y: 0,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		img: null,
		name: "",
		displayName: "owner-hover",
		displayBars: "owner-hover",
		disposition: "neutral",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
		...overrides,
	} as TokenDoc;
}

describe("token geometry", () => {
	test("size and centre follow grid units", () => {
		const t = token({ id: "a", x: 100, y: 200, width: 2, height: 1 });
		expect(tokenBounds(t, 100)).toEqual({ x: 100, y: 200, width: 200, height: 100 });
		expect(tokenCenter(t, 100)).toEqual({ x: 200, y: 250 });
	});

	test("hit test respects rotation about the centre", () => {
		// 3x1 横条，绕中心转 90 度后变成竖条
		const t = token({ id: "a", x: 0, y: 0, width: 3, height: 1, rotation: 90 });
		// 转后覆盖 x∈[100,200]、y∈[-100,200]
		expect(hitTestToken(t, 100, { x: 150, y: 190 })).toBe(true);
		expect(hitTestToken(t, 100, { x: 150, y: -90 })).toBe(true);
		expect(hitTestToken(t, 100, { x: 150, y: 240 })).toBe(false);
		// 转前横条的最左端现在已经不在条内
		expect(hitTestToken(t, 100, { x: 5, y: 50 })).toBe(false);
	});

	test("top token wins: higher elevation, then later sort order", () => {
		const low = token({ id: "low", sort: 5 });
		const later = token({ id: "later", sort: 6 });
		const flying = token({ id: "flying", sort: 1, elevation: 10 });
		const point = { x: 50, y: 50 };
		expect(pickTopToken([low, later], 100, point)?.id).toBe("later");
		expect(pickTopToken([low, later, flying], 100, point)?.id).toBe("flying");
		expect(pickTopToken([low], 100, { x: 500, y: 500 })).toBeUndefined();
	});

	test("box select picks tokens whose bounds intersect the rectangle", () => {
		const tokens = [
			token({ id: "in", x: 100, y: 100 }),
			token({ id: "edge", x: 300, y: 100 }),
			token({ id: "out", x: 600, y: 600 }),
		];
		const rect = normalizeRect({ x: 350, y: 250 }, { x: 50, y: 50 });
		expect(rect).toEqual({ x: 50, y: 50, width: 300, height: 200 });
		expect(tokensInRect(tokens, 100, rect)).toEqual(["in", "edge"]);
	});
});

describe("selection math", () => {
	test("plain press selects only the token", () => {
		expect(selectOnPress({ current: ["a"], hitId: "b", additive: false })).toEqual({
			selection: ["b"],
			onTap: "none",
		});
	});

	test("pressing a member of a multi-selection keeps the group until release", () => {
		const outcome = selectOnPress({ current: ["a", "b"], hitId: "b", additive: false });
		expect(outcome).toEqual({ selection: ["a", "b"], onTap: "collapse" });
		expect(applyTapOutcome(outcome.selection, "b", outcome.onTap)).toEqual(["b"]);
	});

	test("shift adds a new token and toggles an existing one on release", () => {
		expect(selectOnPress({ current: ["a"], hitId: "b", additive: true })).toEqual({
			selection: ["a", "b"],
			onTap: "none",
		});
		const outcome = selectOnPress({ current: ["a", "b"], hitId: "b", additive: true });
		expect(outcome).toEqual({ selection: ["a", "b"], onTap: "remove" });
		expect(applyTapOutcome(outcome.selection, "b", outcome.onTap)).toEqual(["a"]);
	});

	test("box selection replaces, or merges when additive", () => {
		expect(mergeBoxSelection(["a"], ["b", "c"], false)).toEqual(["b", "c"]);
		expect(mergeBoxSelection(["a", "b"], ["b", "c"], true)).toEqual(["a", "b", "c"]);
	});
});

describe("snapping", () => {
	const one = { width: 100, height: 100 };
	const two = { width: 200, height: 200 };

	test("square: odd-sized tokens snap to cell centres", () => {
		const snapped = snapTokenTopLeft(grid(), { x: 137, y: 262 }, one, true);
		expect(snapped).toEqual({ x: 100, y: 300 });
	});

	test("square: even-sized tokens snap to grid lines", () => {
		const snapped = snapTokenTopLeft(grid(), { x: 137, y: 262 }, two, true);
		expect(snapped.x % 100).toBe(0);
		expect(snapped.y % 100).toBe(0);
		expect(snapped).toEqual({ x: 100, y: 300 });
	});

	test("disabled snapping and gridless leave the point alone", () => {
		expect(snapTokenTopLeft(grid(), { x: 137, y: 262 }, one, false)).toEqual({ x: 137, y: 262 });
		expect(snapTokenTopLeft(grid("gridless"), { x: 137, y: 262 }, one, true)).toEqual({ x: 137, y: 262 });
	});

	test.each(["hex-rows-odd", "hex-rows-even", "hex-cols-odd", "hex-cols-even"] as const)(
		"%s: a 1x1 token ends up centred on a hex centre",
		(type) => {
			const g = grid(type, 120);
			const size = { width: 120, height: 120 };
			for (const probe of [
				{ x: 333, y: 271 },
				{ x: 61, y: 402 },
				{ x: 507, y: 555 },
			]) {
				const topLeft = snapTokenTopLeft(g, probe, size, true);
				const centre = { x: topLeft.x + 60, y: topLeft.y + 60 };
				const cell = g.getOffset(centre);
				const expected = g.getCenter(cell);
				expect(centre.x).toBeCloseTo(expected.x, 6);
				expect(centre.y).toBeCloseTo(expected.y, 6);
			}
		},
	);

	test("hex: even-sized tokens snap to a hex vertex", () => {
		const g = grid("hex-rows-odd", 120);
		const size = { width: 240, height: 240 };
		const topLeft = snapTokenTopLeft(g, { x: 300, y: 300 }, size, true);
		const centre = { x: topLeft.x + 120, y: topLeft.y + 120 };
		const cell = g.getOffset(centre);
		const vertices = g.getVertices(cell);
		const nearest = Math.min(
			...vertices.map((v) => Math.hypot(v.x - centre.x, v.y - centre.y)),
		);
		expect(nearest).toBeLessThan(1e-6);
	});

	test("clamp keeps the whole token inside the canvas", () => {
		const canvas = { x: -50, y: -50, width: 500, height: 400 };
		expect(clampTopLeft({ x: -300, y: -300 }, one, canvas)).toEqual({ x: -50, y: -50 });
		expect(clampTopLeft({ x: 900, y: 900 }, one, canvas)).toEqual({ x: 350, y: 250 });
		// token larger than the canvas pins to the origin corner
		expect(clampTopLeft({ x: 5, y: 5 }, { width: 900, height: 900 }, canvas)).toEqual({ x: -50, y: -50 });
	});

	test("arrow-key nudge moves one cell on square grids", () => {
		expect(nudgeTopLeft(grid(), { x: 100, y: 100 }, one, { dx: 1, dy: 0 })).toEqual({ x: 200, y: 100 });
		expect(nudgeTopLeft(grid(), { x: 100, y: 100 }, one, { dx: 0, dy: -1 })).toEqual({ x: 100, y: 0 });
	});

	test.each(["hex-rows-odd", "hex-cols-even"] as const)(
		"%s: nudge lands on an adjacent hex centre in the pressed direction",
		(type) => {
			const g = grid(type, 120);
			const size = { width: 120, height: 120 };
			const start = snapTokenTopLeft(g, { x: 400, y: 400 }, size, true);
			const startCentre = { x: start.x + 60, y: start.y + 60 };
			const startCell = g.getOffset(startCentre);
			for (const direction of [
				{ dx: 1, dy: 0 },
				{ dx: -1, dy: 0 },
				{ dx: 0, dy: 1 },
				{ dx: 0, dy: -1 },
			] as const) {
				const moved = nudgeTopLeft(g, start, size, direction);
				const centre = { x: moved.x + 60, y: moved.y + 60 };
				const cell = g.getOffset(centre);
				expect(g.cellDistance(startCell, cell)).toBe(1);
				const expected = g.getCenter(cell);
				expect(centre.x).toBeCloseTo(expected.x, 6);
				expect(centre.y).toBeCloseTo(expected.y, 6);
				// 方向大致一致
				const dot = (centre.x - startCentre.x) * direction.dx + (centre.y - startCentre.y) * direction.dy;
				expect(dot).toBeGreaterThan(0);
			}
		},
	);
});

describe("drag positions", () => {
	const canvas = { x: 0, y: 0, width: 1000, height: 800 };
	const origins: DragOrigin[] = [
		{ id: "a", topLeft: { x: 100, y: 100 }, size: { width: 100, height: 100 } },
		{ id: "b", topLeft: { x: 300, y: 100 }, size: { width: 100, height: 100 } },
	];

	test("the group keeps formation and snaps by the grabbed token", () => {
		const positions = computeDragPositions({
			origins,
			primaryId: "a",
			delta: { x: 143, y: 61 },
			grid: grid(),
			snap: true,
			canvas,
		});
		expect(positions.get("a")).toEqual({ x: 200, y: 200 });
		expect(positions.get("b")).toEqual({ x: 400, y: 200 });
	});

	test("snapping off moves by the raw delta", () => {
		const positions = computeDragPositions({
			origins,
			primaryId: "a",
			delta: { x: 143, y: 61 },
			grid: grid(),
			snap: false,
			canvas,
		});
		expect(positions.get("a")).toEqual({ x: 243, y: 161 });
		expect(positions.get("b")).toEqual({ x: 443, y: 161 });
	});

	test("the group is clamped as a whole so nobody leaves the canvas", () => {
		const positions = computeDragPositions({
			origins,
			primaryId: "a",
			delta: { x: 5000, y: -5000 },
			grid: grid(),
			snap: false,
			canvas,
		});
		// b 在右侧，最远只能到 900；整组随之停下，队形不变
		expect(positions.get("b")).toEqual({ x: 900, y: 0 });
		expect(positions.get("a")).toEqual({ x: 700, y: 0 });
	});
});

describe("drag preview scheduler", () => {
	function harness(intervalMs = 100) {
		let now = 0;
		const timers: Array<{ at: number; fn: () => void; id: number }> = [];
		let nextId = 1;
		const sent: Array<{ id: string; position: { x: number; y: number } | null; gmOnly: boolean }> = [];
		const scheduler = new DragPreviewScheduler(
			{
				send: (id, position, options) =>
					sent.push({ id, position, gmOnly: options.gmOnly }),
			},
			{
				now: () => now,
				setTimeout: (fn, ms) => {
					const id = nextId++;
					timers.push({ at: now + ms, fn, id });
					return id;
				},
				clearTimeout: (handle) => {
					const index = timers.findIndex((timer) => timer.id === handle);
					if (index >= 0) timers.splice(index, 1);
				},
			},
			intervalMs,
		);
		return {
			scheduler,
			sent,
			advance(ms: number) {
				now += ms;
				for (const timer of timers.filter((entry) => entry.at <= now).sort((a, b) => a.at - b.at)) {
					timers.splice(timers.indexOf(timer), 1);
					timer.fn();
				}
			},
		};
	}

	const positions = (entries: Array<[string, number]>) =>
		new Map(entries.map(([id, x]) => [id, { x, y: 0 }] as const));
	const never = () => false;

	test("a single token is limited to the configured rate with trailing delivery", () => {
		const h = harness(100);
		h.scheduler.update(positions([["a", 1]]), never);
		expect(h.sent).toHaveLength(1);
		h.scheduler.update(positions([["a", 2]]), never);
		h.scheduler.update(positions([["a", 3]]), never);
		expect(h.sent).toHaveLength(1);
		h.advance(100);
		expect(h.sent).toHaveLength(2);
		expect(h.sent[1]?.position).toEqual({ x: 3, y: 0 });
	});

	test("several tokens share the budget round-robin instead of flooding", () => {
		const h = harness(100);
		h.scheduler.update(positions([["a", 1], ["b", 1], ["c", 1]]), never);
		expect(h.sent.map((m) => m.id)).toEqual(["a"]);
		h.advance(100);
		h.advance(100);
		expect(h.sent.map((m) => m.id)).toEqual(["a", "b", "c"]);
	});

	test("unchanged positions are not resent", () => {
		const h = harness(100);
		h.scheduler.update(positions([["a", 1]]), never);
		h.advance(100);
		h.scheduler.update(positions([["a", 1]]), never);
		h.advance(100);
		expect(h.sent).toHaveLength(1);
	});

	test("finish clears every token that was previewed, keeping gmOnly", () => {
		const h = harness(100);
		h.scheduler.update(positions([["a", 1]]), (id) => id === "a");
		h.advance(100);
		h.scheduler.finish();
		expect(h.sent.at(-1)).toEqual({ id: "a", position: null, gmOnly: true });
		// 之后不再有待发
		h.advance(1000);
		expect(h.sent).toHaveLength(2);
	});
});

describe("token interaction overrides", () => {
	function clock() {
		const timers = new Map<number, () => void>();
		let next = 1;
		return {
			clock: {
				setTimeout: (fn: () => void) => {
					timers.set(next, fn);
					return next++;
				},
				clearTimeout: (handle: unknown) => {
					timers.delete(handle as number);
				},
			},
			fireAll() {
				for (const [id, fn] of [...timers]) {
					timers.delete(id);
					fn();
				}
			},
			count: () => timers.size,
		};
	}

	test("override holds until the document reaches it", () => {
		const fake = clock();
		const interaction = new TokenInteraction(fake.clock);
		const cleared: string[][] = [];
		interaction.subscribe((ids) => cleared.push([...ids]));
		interaction.set(new Map([["a", { x: 200, y: 100 }]]));
		expect(interaction.get("a")).toEqual({ x: 200, y: 100 });
		interaction.settle(["a"], OVERRIDE_SETTLE_MS);
		expect(interaction.resolveIfReached("a", { x: 100, y: 100 })).toBe(false);
		expect(interaction.has("a")).toBe(true);
		expect(interaction.resolveIfReached("a", { x: 200, y: 100 })).toBe(true);
		expect(interaction.has("a")).toBe(false);
		expect(fake.count()).toBe(0);
	});

	test("settled overrides expire on their own and failure releases at once", () => {
		const fake = clock();
		const interaction = new TokenInteraction(fake.clock);
		interaction.set(new Map([["a", { x: 1, y: 1 }], ["b", { x: 2, y: 2 }]]));
		interaction.settle(["a"]);
		interaction.clear(["b"]);
		expect(interaction.has("b")).toBe(false);
		fake.fireAll();
		expect(interaction.has("a")).toBe(false);
	});
});
