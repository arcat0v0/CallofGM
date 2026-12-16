import { describe, expect, test } from "bun:test";
import { createGrid, defaultMapConfig, PrototypeToken } from "@cogm/shared";
import type { MapSession } from "../src/features/map/map-session";
import type { SceneDocStoreChange } from "../src/features/map/store/scene-doc-store";
import { placeToken } from "../src/features/map/tokens/placement-actions";
import {
	findFreeCenter,
	parsePrototypeToken,
	placementCells,
	planPlacement,
	type PlacementContext,
	type PlacementSource,
} from "../src/features/map/tokens/placement";

const square = createGrid({ type: "square", size: 100, distance: 5, units: "ft", offsetX: 0, offsetY: 0 });
const hex = createGrid({ type: "hex-rows-odd", size: 120, distance: 1, units: "mi", offsetX: 0, offsetY: 0 });
const canvas = { x: 0, y: 0, width: 2000, height: 1500 };

function context(overrides: Partial<PlacementContext> = {}): PlacementContext {
	return {
		grid: square,
		center: { x: 1000, y: 700 },
		canvas,
		occupied: [],
		defaultBarKeys: ["hp"],
		...overrides,
	};
}

const pc: PlacementSource = {
	kind: "linked",
	characterId: "pc-1",
	name: "Ada",
	img: "portrait-1",
	role: "pc",
	ownerUserId: "user-1",
};

describe("placement planning", () => {
	test("a linked PC token is centred on the target cell and owned by its player", () => {
		const input = planPlacement(pc, context());
		expect(input).toMatchObject({
			characterId: "pc-1",
			name: "Ada",
			img: "portrait-1",
			disposition: "friendly",
			displayName: "always",
			bars: ["hp"],
			ownerUserIds: ["user-1"],
		});
		// 1x1 token centred on a cell centre (1050, 750) -> top-left (1000, 700)
		expect([input.x, input.y]).toEqual([1000, 700]);
	});

	test("a linked NPC defaults to GM-only display and has no owner", () => {
		const input = planPlacement({ ...pc, role: "npc", ownerUserId: null }, context());
		expect(input).toMatchObject({
			disposition: "neutral",
			displayName: "owner-hover",
			displayBars: "owner-hover",
			ownerUserIds: [],
		});
	});

	test("occupied cells are skipped so stacked placements fan out", () => {
		const first = planPlacement(pc, context());
		const occupied = [{ x: (first.x ?? 0) + 50, y: (first.y ?? 0) + 50 }];
		const second = planPlacement(pc, context({ occupied }));
		expect([second.x, second.y]).not.toEqual([first.x, first.y]);
		// still exactly one cell away
		expect(Math.hypot((second.x ?? 0) - (first.x ?? 0), (second.y ?? 0) - (first.y ?? 0))).toBeLessThanOrEqual(142);
	});

	test("a spawned NPC sends the library id and lets the server apply its prototype", () => {
		const prototype = PrototypeToken.parse({ width: 2, height: 2, disposition: "hostile", bars: ["hp"] });
		const source: PlacementSource = { kind: "spawn", characterId: "npc-9", name: "Ghoul", prototype };
		expect(placementCells(source)).toEqual({ width: 2, height: 2 });
		const input = planPlacement(source, context());
		expect(input.spawn).toEqual({ characterId: "npc-9" });
		// 原型已带条与阵营：不覆盖
		expect(input).not.toHaveProperty("bars");
		expect(input).not.toHaveProperty("disposition");
		// 2x2 token 吸附到格线，保证压在四个格上
		expect((input.x ?? 0) % 100).toBe(0);
		expect((input.y ?? 0) % 100).toBe(0);
	});

	test("spawn without a prototype defaults to hostile with the rule's default bars", () => {
		const input = planPlacement(
			{ kind: "spawn", characterId: "npc-9", name: "Ghoul", prototype: null },
			context(),
		);
		expect(input).toMatchObject({ disposition: "hostile", bars: ["hp"] });
	});

	test("a prototype without bars still gets the default bars", () => {
		const prototype = PrototypeToken.parse({ disposition: "neutral" });
		const input = planPlacement(
			{ kind: "spawn", characterId: "n", name: "x", prototype },
			context(),
		);
		expect(input.bars).toEqual(["hp"]);
		expect(input).not.toHaveProperty("disposition");
	});

	test("positions stay inside the canvas", () => {
		const input = planPlacement(pc, context({ center: { x: 99_999, y: -99_999 } }));
		expect(input.x).toBe(1900);
		expect(input.y).toBe(0);
	});

	test("drops without snapping keep the exact drop point", () => {
		const input = planPlacement(pc, context({ center: { x: 333, y: 444 }, snap: false }));
		expect([input.x, input.y]).toEqual([283, 394]);
	});

	test("hex placement lands on a hex centre", () => {
		const input = planPlacement(pc, context({ grid: hex, center: { x: 500, y: 400 } }));
		const centre = { x: (input.x ?? 0) + 60, y: (input.y ?? 0) + 60 };
		const expected = hex.getCenter(hex.getOffset(centre));
		expect(centre.x).toBeCloseTo(expected.x, 6);
		expect(centre.y).toBeCloseTo(expected.y, 6);
	});
});

describe("findFreeCenter", () => {
	test("returns the wanted cell centre when free", () => {
		expect(findFreeCenter(square, { x: 130, y: 170 }, [])).toEqual({ x: 150, y: 150 });
	});

	test("walks outward through neighbours (hex included)", () => {
		const wanted = hex.getCenter(hex.getOffset({ x: 500, y: 400 }));
		const found = findFreeCenter(hex, wanted, [wanted]);
		expect(hex.cellDistance(hex.getOffset(wanted), hex.getOffset(found))).toBe(1);
	});

	test("gridless uses a spiral of grid-sized steps", () => {
		const gridless = createGrid({ type: "gridless", size: 100, distance: 5, units: "ft", offsetX: 0, offsetY: 0 });
		const found = findFreeCenter(gridless, { x: 500, y: 500 }, [{ x: 500, y: 500 }]);
		expect(Math.hypot(found.x - 500, found.y - 500)).toBeGreaterThanOrEqual(100);
	});
});

describe("prototype parsing", () => {
	test("accepts a stored prototype and rejects junk", () => {
		expect(parsePrototypeToken(JSON.stringify({ width: 3, height: 3 }))?.width).toBe(3);
		expect(parsePrototypeToken("{")).toBeNull();
		expect(parsePrototypeToken(null)).toBeNull();
		expect(parsePrototypeToken(JSON.stringify({ width: -4 }))).toBeNull();
	});
});

function placementSession(create: () => Promise<string[]>) {
	const docs = new Set<string>();
	const selections: string[][] = [];
	const modes: string[] = [];
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const session = {
		host: { getRuleId: () => null },
		engine: {
			config: defaultMapConfig(),
			getView: () => ({ center: { x: 700, y: 400 } }),
			canvasBounds: canvas,
			setToolMode: (mode: string) => modes.push(mode),
			setSelection: (selection: string[]) => selections.push(selection),
		},
		store: {
			create,
			permissions: { isGm: true },
			getSceneId: () => "scene",
			getDocs: () => [],
			getDoc: (_: string, id: string) => docs.has(id) ? { id } : undefined,
			subscribe(listener: (change: SceneDocStoreChange) => void) {
				listeners.add(listener);
				return () => listeners.delete(listener);
			},
		},
	} as unknown as MapSession;
	function emit(change: SceneDocStoreChange) {
		for (const listener of listeners) listener(change);
	}
	function publish(id: string) {
		docs.add(id);
		emit({ type: "docs", collection: "tokens", added: [], updated: [], removedIds: [] });
	}
	return { session, selections, modes, listeners, emit, publish };
}

describe("placeToken 等待服务端回执与可见文档", () => {
	test("回执先到，其他棋子的广播不会抢走选择", async () => {
		const s = placementSession(async () => ["new"]);
		const result = placeToken(s.session, pc);
		await Promise.resolve();
		s.publish("other");
		expect(s.selections).toEqual([]);
		s.publish("new");
		expect(await result).toEqual(["new"]);
		expect(s.modes).toEqual(["select"]);
		expect(s.selections).toEqual([["new"]]);
		expect(s.listeners.size).toBe(0);
	});

	test("文档先到时须等创建成功才选中", async () => {
		const s = placementSession(async () => ["new"]);
		const result = placeToken(s.session, pc);
		s.publish("new");
		expect(s.selections).toEqual([]);
		await result;
		expect(s.selections).toEqual([["new"]]);
		expect(s.listeners.size).toBe(0);
	});

	test("创建失败或缺少 ID 时保留当前选择", async () => {
		for (const create of [async () => { throw new Error("denied"); }, async () => []]) {
			const s = placementSession(create);
			s.publish("other");
			await expect(placeToken(s.session, pc)).rejects.toThrow();
			expect(s.modes).toEqual([]);
			expect(s.selections).toEqual([]);
			expect(s.listeners.size).toBe(0);
		}
	});

	test("切图、切楼层、面板关闭、引擎销毁后不处理旧回执", async () => {
		for (const change of ["scene", "level", "close", "destroy"]) {
			const s = placementSession(async () => ["new"]);
			const controller = new AbortController();
			const result = placeToken(s.session, pc, { signal: controller.signal });
			if (change === "scene") s.emit({ type: "reset" });
			if (change === "level") s.emit({ type: "reset", levelChanged: true });
			if (change === "close") controller.abort();
			if (change === "destroy") Object.assign(s.session.engine, { isDestroyed: true });
			s.publish("new");
			expect(await result).toEqual([]);
			expect(s.modes).toEqual([]);
			expect(s.selections).toEqual([]);
			expect(s.listeners.size).toBe(0);
		}
	});
});
