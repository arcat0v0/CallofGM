import { describe, expect, test } from "bun:test";
import type { TurnCombatant, TurnTrackerView } from "@cogm/shared";
import { TurnHighlight } from "../src/features/map/turn/turn-highlight";
import {
	activeTurnTokenIds,
	combatantFocusPoint,
	tokenForCombatant,
	tokensForCombatant,
} from "../src/features/map/turn/turn-link";
import { focusCombatant } from "../src/features/map/turn/turn-sync";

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
		const session = {
			engine: {
				config: { grid: { type: "square", size: 100, distance: 5, units: "ft", offsetX: 0, offsetY: 0 } },
				focusOn: (point: unknown, options: unknown) => {
					calls.push({ point, options });
				},
			},
			store: { getDocs: () => docs },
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
