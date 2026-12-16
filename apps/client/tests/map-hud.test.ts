import { describe, expect, test } from "bun:test";
import type { SceneActor, SceneDocPolicyContext } from "@cogm/shared";
import {
	clampRingCenter,
	placeFloatingPanel,
	placeTokenActions,
	ringPositions,
} from "../src/features/map/hud/hud-position";
import {
	deleteTokens,
	editableTokens,
	toggleListItem,
	updateTokens,
} from "../src/features/map/hud/token-updates";
import type { MapSession } from "../src/features/map/map-session";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";

const container = { width: 1000, height: 700 };
const panel = { width: 288, height: 360 };

describe("floating HUD placement", () => {
	const bar = { width: 240, height: 46 };
	test("操作条居中贴在棋子上方，顶部空间不足翻到下方", () => {
		const anchor = { x: 460, y: 150, width: 80, height: 80 };
		expect(placeTokenActions(anchor, bar, container)).toEqual({
			left: 380, top: 90, side: "top",
		});
		expect(placeTokenActions({ ...anchor, y: 6 }, bar, container)).toEqual({
			left: 380, top: 100, side: "bottom",
		});
	});

	test("1440×900 工作台框选两枚 24px 棋子时，操作条避开上一枚棋子和两枚名牌", () => {
		// 截图中的棋子中心为 (732, 528)、(852, 600)，操作条宽 276px，名牌预留 12px。
		const screen = { width: 1440, height: 900 };
		const actions = { width: 276, height: 46 };
		const first = { x: 720, y: 516, width: 24, height: 36 };
		const last = { x: 840, y: 588, width: 24, height: 36 };
		expect(placeTokenActions(last, actions, screen).top).toBe(528);
		const placed = placeTokenActions(last, actions, screen, [first]);
		expect(placed.top).toBeGreaterThanOrEqual(last.y + last.height);
		expect(placed.top + actions.height).toBeLessThanOrEqual(screen.height - 8);

		// 下方空间不足时，应回到整组选区上方。
		const low = placeTokenActions(last, actions, { ...screen, height: 650 }, [first]);
		expect(low.top + actions.height).toBeLessThanOrEqual(first.y);
	});

	test("操作条在画布四角不越界，超大棋子上下均放不下则换到侧面", () => {
		for (const x of [-30, 960]) {
			for (const y of [-30, 650]) {
				const pos = placeTokenActions({ x, y, width: 80, height: 80 }, bar, container);
				expect(pos.top).toBeGreaterThanOrEqual(8);
				expect(pos.left).toBeGreaterThanOrEqual(8);
				expect(pos.left + bar.width).toBeLessThanOrEqual(container.width - 8);
				expect(pos.top + bar.height).toBeLessThanOrEqual(container.height - 8);
			}
		}
		const tall = { x: 850, y: 0, width: 120, height: 680 };
		expect(placeTokenActions(tall, bar, container).side).toBe("left");
	});

	test("prefers the right of the token and aligns to its top", () => {
		const placed = placeFloatingPanel({ x: 200, y: 150, width: 80, height: 80 }, panel, container);
		expect(placed).toEqual({ left: 294, top: 150, side: "right" });
	});

	test("flips to the left when the right side is cramped", () => {
		const placed = placeFloatingPanel({ x: 800, y: 150, width: 80, height: 80 }, panel, container);
		expect(placed.side).toBe("left");
		expect(placed.left).toBe(800 - 14 - panel.width);
	});

	test("stays inside the container vertically and horizontally", () => {
		const low = placeFloatingPanel({ x: 200, y: 650, width: 80, height: 80 }, panel, container);
		expect(low.top).toBe(700 - 360 - 8);
		const tiny = placeFloatingPanel({ x: 10, y: -50, width: 80, height: 80 }, panel, { width: 300, height: 400 });
		expect(tiny.left).toBeGreaterThanOrEqual(8);
		expect(tiny.top).toBe(8);
	});
});

describe("ring menu geometry", () => {
	test("first button is straight up, the rest are spread evenly clockwise", () => {
		const points = ringPositions(4, 80);
		expect(points[0]?.x).toBeCloseTo(0, 6);
		expect(points[0]?.y).toBeCloseTo(-80, 6);
		expect(points[1]?.x).toBeCloseTo(80, 6);
		expect(points[1]?.y).toBeCloseTo(0, 6);
		expect(points[2]?.y).toBeCloseTo(80, 6);
		expect(points[3]?.x).toBeCloseTo(-80, 6);
		for (const point of ringPositions(6, 80)) {
			expect(Math.hypot(point.x, point.y)).toBeCloseTo(80, 6);
		}
	});

	test("the centre is clamped so every button stays on screen", () => {
		const screen = { width: 374, height: 338 };
		expect(clampRingCenter({ x: 2, y: 2 }, 76, 56, screen)).toEqual({ x: 108, y: 108 });
		expect(clampRingCenter({ x: 900, y: 900 }, 76, 56, screen)).toEqual({ x: 374 - 108, y: 338 - 108 });
		expect(clampRingCenter({ x: 150, y: 150 }, 76, 56, screen)).toEqual({ x: 150, y: 150 });
	});
});

describe("list toggling", () => {
	test("adds, removes and caps the list length keeping the newest", () => {
		expect(toggleListItem(["hp"], "mp", 3)).toEqual(["hp", "mp"]);
		expect(toggleListItem(["hp", "mp"], "hp", 3)).toEqual(["mp"]);
		expect(toggleListItem(["a", "b", "c"], "d", 3)).toEqual(["b", "c", "d"]);
	});
});

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: null };
const POLICY: SceneDocPolicyContext = { allowPlayerDrawings: true };

function token(id: string, overrides: Partial<TokenDoc> = {}): TokenDoc {
	return {
		id,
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
		name: id,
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

function session(actor: SceneActor, tokens: TokenDoc[]) {
	const updates: unknown[] = [];
	const removals: unknown[] = [];
	const errors: unknown[] = [];
	const fake = {
		engine: { reportCommandError: (error: unknown) => errors.push(error) },
		store: {
			getDocs: () => tokens,
			permissions: createScenePermissions(actor, POLICY),
			update: async (_collection: string, patches: unknown) => {
				updates.push(patches);
			},
			remove: async (_collection: string, ids: unknown) => {
				removals.push(ids);
			},
		},
	} as unknown as MapSession;
	return { session: fake, tokens, updates, removals, errors };
}

describe("HUD updates respect permissions", () => {
	const own = token("own", { ownerUserIds: ["u1"] });
	const other = token("other", { ownerUserIds: ["u9"] });

	test("a player may only rotate their own token", async () => {
		const h = session(PLAYER, [own, other]);
		expect(editableTokens(h.session, [own, other], ["rotation"]).map((t) => t.id)).toEqual(["own"]);
		await updateTokens(h.session, [own, other], { rotation: 90 });
		expect(h.updates).toEqual([[{ id: "own", rotation: 90 }]]);
	});

	test("players cannot change hidden, size, disposition or anything else", async () => {
		const h = session(PLAYER, [own]);
		await updateTokens(h.session, [own], { hidden: true });
		await updateTokens(h.session, [own], { width: 3, height: 3 });
		await updateTokens(h.session, [own], { disposition: "hostile" });
		await updateTokens(h.session, [own], { rotation: 10, elevation: 5 });
		expect(h.updates).toEqual([]);
	});

	test("the GM may change everything on every token in one batch", async () => {
		const h = session(GM, [own, other]);
		await updateTokens(h.session, [own, other], { hidden: true, statusIds: ["dead"] });
		expect(h.updates).toEqual([
			[
				{ id: "own", hidden: true, statusIds: ["dead"] },
				{ id: "other", hidden: true, statusIds: ["dead"] },
			],
		]);
	});

	test("only the GM deletes tokens; players' attempts send nothing", async () => {
		const player = session(PLAYER, [own]);
		await deleteTokens(player.session, ["own"]);
		expect(player.removals).toEqual([]);
		const gm = session(GM, [own, other]);
		await deleteTokens(gm.session, ["own", "other"]);
		expect(gm.removals).toEqual([["own", "other"]]);
	});

	test("a failed update is reported through the engine instead of throwing", async () => {
		const h = session(GM, [own]);
		const failure = new Error("nope");
		(h.session.store as unknown as { update: () => Promise<void> }).update = () => Promise.reject(failure);
		await updateTokens(h.session, [own], { rotation: 45 });
		expect(h.errors).toEqual([failure]);
	});
});
