import { describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneActor,
	TokenData,
	type TurnCombatant,
	type TurnTrackerView,
} from "@cogm/shared";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import { TurnHighlight } from "../src/features/map/turn/turn-highlight";
import {
	activeTurnTokenIds,
	combatantFocusPoint,
	combatantForToken,
	tokenForCombatant,
	tokensForCombatant,
} from "../src/features/map/turn/turn-link";
import {
	combatantHasToken,
	focusActiveCombatant,
	focusCombatant,
	focusableCombatantIds,
	visibleActiveCombatantToken,
} from "../src/features/map/turn/turn-sync";

type Token = Parameters<typeof tokenForCombatant>[1][number];

function token(id: string, characterId: string | null, x = 0, y = 0, size = 1): Token {
	return { id, characterId, x, y, width: size, height: size };
}

function combatant(overrides: Partial<TurnCombatant> = {}): TurnCombatant {
	return {
		id: "c1",
		characterId: "char-1",
		tokenId: null,
		name: "艾达",
		kind: "pc",
		hidden: false,
		acting: false,
		order: 10,
		badges: [],
		...overrides,
	};
}

function view(combatants: TurnCombatant[], active = true): TurnTrackerView {
	return { mode: "initiative", round: 1, active, combatants };
}

const tokens: Token[] = [
	token("t-ada", "char-1", 100, 200),
	token("t-ghoul-a", "char-2", 400, 400, 2),
	token("t-ghoul-b", "char-2", 800, 400, 2),
	token("t-prop", null, 0, 0),
];

describe("回合追踪器与地图 token 的对应", () => {
	test("按人物对应到 token；没有 token 的参战者不对应", () => {
		expect(tokenForCombatant(combatant(), tokens)?.id).toBe("t-ada");
		expect(tokensForCombatant(combatant({ characterId: "none" }), tokens)).toEqual([]);
		expect(tokensForCombatant(combatant({ characterId: null }), tokens)).toEqual([]);
	});

	test("显式 tokenId 优先于按人物查找，失效的 tokenId 退回按人物", () => {
		expect(
			tokenForCombatant(combatant({ characterId: "char-1", tokenId: "t-prop" }), tokens)?.id,
		).toBe("t-prop");
		expect(
			tokenForCombatant(combatant({ characterId: "char-1", tokenId: "gone" }), tokens)?.id,
		).toBe("t-ada");
	});

	test("同一人物有多个 token 时全部返回，定位取文档顺序里的第一个", () => {
		const ghoul = combatant({ characterId: "char-2" });
		expect(tokensForCombatant(ghoul, tokens).map((t) => t.id)).toEqual([
			"t-ghoul-a",
			"t-ghoul-b",
		]);
		expect(tokenForCombatant(ghoul, tokens)?.id).toBe("t-ghoul-a");
	});

	test("点击参战者平移到 token 中心（按格数换算像素）", () => {
		expect(combatantFocusPoint(combatant(), tokens, 100)).toEqual({ x: 150, y: 250 });
		expect(
			combatantFocusPoint(combatant({ characterId: "char-2" }), tokens, 100),
		).toEqual({ x: 500, y: 500 });
		expect(combatantFocusPoint(combatant({ characterId: "none" }), tokens, 100)).toBeNull();
	});
});

describe("当前行动者高亮", () => {
	test("只高亮正在行动的参战者对应的 token", () => {
		const ids = activeTurnTokenIds(
			view([
				combatant({ id: "a", characterId: "char-1", acting: true }),
				combatant({ id: "b", characterId: "char-2", acting: false }),
			]),
			tokens,
		);
		expect(ids).toEqual(["t-ada"]);
	});

	test("聚光灯类规则可以有多个行动者；同一人物的多个 token 一并高亮", () => {
		const spotlight = {
			...view([
				combatant({ id: "a", characterId: "char-1", acting: true, order: null }),
				combatant({ id: "b", characterId: "char-2", acting: true, order: null }),
			]),
			mode: "spotlight",
		};
		const ids = activeTurnTokenIds(
			spotlight,
			tokens,
		);
		expect(ids.sort()).toEqual(["t-ada", "t-ghoul-a", "t-ghoul-b"]);
		expect(activeTurnTokenIds({
			...spotlight,
			combatants: spotlight.combatants.map(entry => ({ ...entry, acting: false })),
		}, tokens)).toEqual([]);
	});

	test("回合未进行、没有视图或行动者不在地图上时没有高亮", () => {
		const acting = combatant({ acting: true });
		expect(activeTurnTokenIds(null, tokens)).toEqual([]);
		expect(activeTurnTokenIds(view([acting], false), tokens)).toEqual([]);
		expect(activeTurnTokenIds(view([acting]), [])).toEqual([]);
		expect(
			activeTurnTokenIds(view([combatant({ characterId: "none", acting: true })]), tokens),
		).toEqual([]);
	});

	test("高亮集合只在内容变化时通知，且不受传入顺序影响", () => {
		const highlight = new TurnHighlight();
		let notified = 0;
		highlight.subscribe(() => {
			notified += 1;
		});
		expect(highlight.set(["a", "b"])).toBe(true);
		expect(highlight.set(["b", "a"])).toBe(false);
		expect(highlight.has("a")).toBe(true);
		expect(highlight.set(["a"])).toBe(true);
		expect(highlight.set([])).toBe(true);
		expect(highlight.set([])).toBe(false);
		expect(notified).toBe(3);
	});
});

describe("focusCombatant", () => {
	function fakeSession(docs: Token[]) {
		const calls: Array<{ point: unknown; options: unknown }> = [];
		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 5,
				units: "ft",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
		});
		const fullDocs = docs.map((doc) => ({
			...TokenData.parse({
				x: doc.x,
				y: doc.y,
				width: doc.width,
				height: doc.height,
				name: doc.id,
				characterId: doc.characterId,
			}),
			id: doc.id,
			sort: 0,
			hidden: false,
			createdBy: null,
		}));
		const session = {
			engine: {
				config,
				getHiddenLayers: () => [],
				getVisibleVision: () => ({}),
				isTokenConcealed: () => false,
				canSeeWorld: () => true,
				focusOn: (point: unknown, options: unknown) => {
					calls.push({ point, options });
				},
			},
			store: {
				permissions: createScenePermissions(
					{ isGm: true, userId: "gm", seatRole: null, characterId: null },
					{ allowPlayerDrawings: true },
				),
				getDocs: (collection: string) => (collection === "tokens" ? fullDocs : []),
			},
		};
		return { session: session as never, calls };
	}

	test("带动画地平移到 token 中心", () => {
		const { session, calls } = fakeSession(tokens);
		expect(focusCombatant(session, combatant())).toBe(true);
		expect(calls).toEqual([{ point: { x: 150, y: 250 }, options: { animate: true } }]);
	});

	test("参战者不在地图上时什么也不做", () => {
		const { session, calls } = fakeSession(tokens);
		expect(focusCombatant(session, combatant({ characterId: "none" }))).toBe(false);
		expect(calls).toEqual([]);
	});
});

describe("combatantForToken 与 visibleActiveCombatantToken", () => {
	test("按显式 tokenId 优先匹配参战者，回合未开始返回 null", () => {
		const explicit = combatant({ id: "c-exp", characterId: "char-1", tokenId: "t-prop" });
		const byChar = combatant({ id: "c-char", characterId: "char-1", tokenId: null });
		const activeView = view([explicit, byChar], true);
		expect(combatantForToken(activeView, { id: "t-prop", characterId: null })?.id).toBe("c-exp");
		expect(combatantForToken(activeView, { id: "t-ada", characterId: "char-1" })?.id).toBe("c-char");
		expect(combatantForToken(view([byChar], false), { id: "t-ada", characterId: "char-1" })).toBeNull();
	});

	test("focusActiveCombatant 遵守隐藏、迷雾、隐形和楼层可见性，不向玩家泄露隐藏敌人位置", () => {
		const config = defaultMapConfig({
			grid: { type: "square", size: 100, distance: 5, units: "m", color: "#000000", alpha: 0.4, offsetX: 0, offsetY: 0 },
		});
		const visibleDoc = {
			...TokenData.parse({ x: 100, y: 200, name: "艾达", characterId: "char-1" }),
			id: "t-ada",
			sort: 0,
			hidden: false,
			createdBy: null,
		};
		const hiddenDoc = {
			...TokenData.parse({ x: 500, y: 500, name: "暗影", characterId: "char-2" }),
			id: "t-shadow",
			sort: 0,
			hidden: true,
			createdBy: null,
		};
		const calls: Array<{ point: unknown; options: unknown }> = [];
		let canSee = true;
		function makeSession(actor: SceneActor) {
			return {
				engine: {
					config,
					getHiddenLayers: () => [],
					getVisibleVision: () => ({}),
					isTokenConcealed: () => false,
					canSeeWorld: () => canSee,
					focusOn: (point: unknown, options: unknown) => calls.push({ point, options }),
				},
				store: {
					permissions: createScenePermissions(actor, { allowPlayerDrawings: true }),
					getDocs: (collection: string) => (collection === "tokens" ? [visibleDoc, hiddenDoc] : []),
				},
			} as never;
		}
		const playerActor: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "char-1" };
		const gmActor: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };

		// 隐藏敌人正在行动：玩家看不到也无法定位
		const hiddenActing = view([combatant({ id: "c2", characterId: "char-2", acting: true, hidden: false })]);
		expect(visibleActiveCombatantToken(makeSession(playerActor), hiddenActing)).toBeNull();
		expect(focusActiveCombatant(makeSession(playerActor), hiddenActing)).toBe(false);
		expect(calls).toHaveLength(0);

		// GM 可以定位隐藏敌人
		expect(focusActiveCombatant(makeSession(gmActor), hiddenActing)).toBe(true);
		expect(calls.at(-1)?.point).toEqual({ x: 550, y: 550 });

		// 视野外时玩家无法定位
		canSee = false;
		const adaActing = view([combatant({ id: "c1", characterId: "char-1", acting: true })]);
		expect(visibleActiveCombatantToken(makeSession(playerActor), adaActing)).toBeNull();

		// 视野内时玩家可定位
		canSee = true;
		expect(focusActiveCombatant(makeSession(playerActor), adaActing)).toBe(true);
		expect(calls.at(-1)?.point).toEqual({ x: 150, y: 250 });

		// combatantHasToken 与 focusCombatant 同样遵守可见性与减少动态效果
		const playerSession = makeSession(playerActor);
		const gmSession = makeSession(gmActor);
		const hiddenTarget = combatant({ id: "c2", characterId: "char-2", hidden: false });
		const visibleTarget = combatant({ id: "c1", characterId: "char-1", hidden: false });
		expect(combatantHasToken(playerSession, hiddenTarget)).toBe(false);
		expect(focusCombatant(playerSession, hiddenTarget)).toBe(false);
		expect(combatantHasToken(gmSession, hiddenTarget)).toBe(true);
		expect(focusCombatant(gmSession, hiddenTarget)).toBe(true);

		// focusableCombatantIds 一次性扫描，不随参战者行数反复遍历
		let tokenReads = 0;
		const playerObj = playerSession as unknown as {
			engine: Record<string, unknown>;
			store: Record<string, unknown>;
		};
		const countingSession = {
			engine: playerObj.engine,
			store: {
				...playerObj.store,
				getDocs: (collection: string) => {
					if (collection === "tokens") {
						tokenReads += 1;
						return [visibleDoc, hiddenDoc];
					}
					return [];
				},
			},
		} as never;
		const focusable = focusableCombatantIds(countingSession, [
			visibleTarget,
			hiddenTarget,
			combatant({ id: "c3", characterId: "none" }),
		]);
		expect(tokenReads).toBe(1);
		expect([...focusable]).toEqual(["c1"]);

		// prefers-reduced-motion: reduce 时关闭动画
		const originalMatchMedia = window.matchMedia;
		window.matchMedia = ((query: string) => ({
			matches: query.includes("prefers-reduced-motion"),
			media: query,
			onchange: null,
			addListener: () => {},
			removeListener: () => {},
			addEventListener: () => {},
			removeEventListener: () => {},
			dispatchEvent: () => false,
		})) as typeof window.matchMedia;
		try {
			expect(focusCombatant(playerSession, visibleTarget)).toBe(true);
			expect(calls.at(-1)).toEqual({
				point: { x: 150, y: 250 },
				options: { animate: false },
			});
		} finally {
			window.matchMedia = originalMatchMedia;
		}
	});
});
