import {
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	spyOn,
	test,
} from "bun:test";
import {
	coc7e,
	defaultMapConfig,
	dnd5e,
	SnapshotCharacter,
	TokenData,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { toast } from "sonner";
import type { MapViewInfo } from "../src/features/map/engine/layers";
import type { MapSession } from "../src/features/map/map-session";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";

const commands: Array<{ type: string; payload: unknown }> = [];
let sendResult: string | null = "cmd-1";

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		commands.push({ type, payload });
		return sendResult;
	},
}));

const { MapSessionProvider } = await import("../src/features/map/map-session");
const { TokenHud } = await import("../src/features/map/hud/token-hud");
const { parseResourceEditInput } = await import(
	"../src/features/map/hud/token-resource-editor"
);
const { createScenePermissions } = await import(
	"../src/features/map/store/scene-doc-store"
);
const { coc7eTokenBars } = await import("../src/rules/coc7e/token");
const { dnd5rTokenBars } = await import("../src/rules/dnd5r/token");
const { dnd5eTokenBars } = await import("../src/rules/dnd5e/token");
const { usePlayStore } = await import("../src/stores/play-store");

const GM = {
	isGm: true,
	userId: "gm-1",
	seatRole: null,
	characterId: null,
} as const;
const PLAYER = {
	isGm: false,
	userId: "pl-1",
	seatRole: "pc",
	characterId: "A",
} as const;

function cocState(overrides: Partial<coc7e.CharacterSessionState> = {}) {
	return coc7e.CharacterSessionState.parse({
		sessionId: "sess-1",
		characterId: "A",
		hp: 12,
		maxHp: 15,
		mp: 8,
		maxMp: 10,
		san: 40,
		maxSan: 80,
		statuses: [],
		tags: [],
		growthMarks: [],
		...overrides,
	});
}

function makeCharacter(id: string, ruleId: string, state: unknown) {
	return SnapshotCharacter.parse({
		characterId: id,
		name: `角色${id}`,
		kind: "pc",
		ruleId,
		sheet: {},
		state,
		currentExpressionKey: null,
		claim: null,
	});
}

function typeValue(element: HTMLElement, value: string) {
	fireEvent.focusIn(element);
	const setter = Object.getOwnPropertyDescriptor(
		HTMLInputElement.prototype,
		"value",
	)?.set;
	setter?.call(element, value);
	fireEvent.input(element);
	fireEvent.keyUp(element);
}

function makeToken(
	id: string,
	characterId: string | null,
	bars: readonly string[] = ["hp"],
): TokenDoc {
	return {
		...TokenData.parse({
			x: 200,
			y: 200,
			name: `棋子${id}`,
			characterId,
			bars,
			displayBars: "always",
		}),
		id: `tok-${id}`,
		sort: 0,
		hidden: false,
		createdBy: null,
	};
}

function mount(
	options: {
		actor?: typeof GM | typeof PLAYER;
		hostKind?: "session" | "module" | "preview";
		ruleId?: "coc7e" | "dnd5r" | "dnd5e";
		state?: unknown;
		bars?: readonly string[];
		connected?: boolean;
	} = {},
) {
	const actor = options.actor ?? GM;
	const hostKind = options.hostKind ?? "session";
	const ruleId = options.ruleId ?? "coc7e";
	const state =
		options.state ??
		(ruleId === "coc7e"
			? cocState()
			: { hp: 12, maxHp: 30, tempHp: 4, conditions: [], exhaustion: 0 });
	let characters = [makeCharacter("A", ruleId, state)];
	const listeners = new Set<() => void>();
	const host = {
		kind: hostKind,
		getRuleId: () => ruleId,
		characters: {
			get: () => characters,
			subscribe: (listener: () => void) => {
				listeners.add(listener);
				return () => {
					listeners.delete(listener);
				};
			},
		},
	};
	const session = {
		engine: { config: defaultMapConfig() },
		store: {
			permissions: createScenePermissions(actor, {
				allowPlayerDrawings: true,
			}),
		},
		host,
	} as unknown as MapSession;
	const view = {
		screen: { width: 960, height: 640 },
		view: { center: { x: 300, y: 200 }, scale: 1 },
	} as unknown as MapViewInfo;
	let currentTokens = [makeToken("A", "A", options.bars ?? ["hp"])];
	const onEditState = mock((_tokenId: string, _characterId: string) => {});
	function renderHud(tokens: readonly TokenDoc[]) {
		return (
			<MapSessionProvider value={session}>
				<TokenHud
					session={session}
					tokens={tokens}
					view={view}
					targets={[]}
					expanded={false}
					onExpandedChange={() => {}}
					onOpenSheet={() => {}}
					onEditState={onEditState}
					onEditSenses={() => {}}
					onDelete={() => {}}
					onClose={() => {}}
				/>
			</MapSessionProvider>
		);
	}
	act(() => {
		usePlayStore.setState({ connected: options.connected ?? true });
	});
	const utils = render(renderHud(currentTokens));
	function setCharacters(next: SnapshotCharacter[]) {
		characters = next;
		for (const listener of [...listeners]) {
			listener();
		}
	}
	function setTokens(next: TokenDoc[]) {
		currentTokens = next;
		utils.rerender(renderHud(next));
	}
	function setState(next: unknown) {
		act(() => {
			setCharacters([makeCharacter("A", ruleId, next)]);
		});
	}
	return { ...utils, session, onEditState, setTokens, setState };
}

beforeEach(() => {
	commands.length = 0;
	sendResult = "cmd-1";
	usePlayStore.getState().reset();
});

afterEach(() => {
	cleanup();
	usePlayStore.getState().reset();
});

describe("token resource edit expressions and rule adapters", () => {
	test("parses exact integers and signed relative amounts only", () => {
		expect(parseResourceEditInput("9")).toEqual({
			mode: "absolute",
			value: 9,
		});
		expect(parseResourceEditInput(" 0 ")).toEqual({
			mode: "absolute",
			value: 0,
		});
		expect(parseResourceEditInput("+3")).toEqual({
			mode: "delta",
			amount: 3,
		});
		expect(parseResourceEditInput("-3")).toEqual({
			mode: "delta",
			amount: -3,
		});
		for (const bad of [
			"",
			"   ",
			"1.5",
			"abc",
			"+",
			"-",
			"9007199254740992",
			"1e3",
		]) {
			expect(parseResourceEditInput(bad)).toBeNull();
		}
	});

	test("CoC7 previews and builds state:edit for HP / MP / SAN absolute and delta", () => {
		const state = cocState();
		expect(
			coc7eTokenBars.edit?.(state, "hp", { mode: "delta", amount: -3 }),
		).toEqual({
			value: 9,
			edit: { hpDelta: -3 },
		});
		expect(
			coc7eTokenBars.edit?.(state, "hp", { mode: "absolute", value: 999 }),
		).toEqual({
			value: 15,
			edit: { hp: 15 },
		});
		expect(
			coc7eTokenBars.edit?.(state, "mp", { mode: "delta", amount: 5 }),
		).toEqual({
			value: 10,
			edit: { mpDelta: 5 },
		});
		expect(
			coc7eTokenBars.edit?.(state, "san", { mode: "delta", amount: -100 }),
		).toEqual({
			value: 0,
			edit: { sanDelta: -100 },
		});
		expect(
			coc7eTokenBars.edit?.(state, "unknown", {
				mode: "absolute",
				value: 1,
			}),
		).toBeNull();
		expect(
			coc7eTokenBars.edit?.(null, "hp", { mode: "absolute", value: 1 }),
		).toBeNull();
	});

	test("dnd5r adapts HP edits to hpDelta or absolute hp and rejects unsupported bars", () => {
		const state = {
			hp: 12,
			maxHp: 30,
			tempHp: 4,
			conditions: [],
			exhaustion: 0,
		};
		expect(
			dnd5rTokenBars.edit?.(state, "hp", { mode: "delta", amount: -3 }),
		).toEqual({
			value: 9,
			edit: { hpDelta: -3 },
		});
		expect(
			dnd5rTokenBars.edit?.(state, "hp", { mode: "absolute", value: 999 }),
		).toEqual({
			value: 30,
			edit: { hp: 30 },
		});
		expect(
			dnd5rTokenBars.edit?.(state, "hp", { mode: "delta", amount: -99 }),
		).toEqual({
			value: 0,
			edit: { hpDelta: -99 },
		});
		expect(
			dnd5rTokenBars.edit?.(state, "hp", {
				mode: "delta",
				amount: Number.MAX_SAFE_INTEGER + 1,
			}),
		).toBeNull();
		expect(
			dnd5rTokenBars.edit?.(state, "hp", { mode: "delta", amount: 1.5 }),
		).toBeNull();
		expect(
			dnd5rTokenBars.edit?.(state, "tempHp", {
				mode: "absolute",
				value: 1,
			}),
		).toBeNull();
		expect(
			dnd5rTokenBars.edit?.(null, "hp", { mode: "absolute", value: 1 }),
		).toBeNull();
	});

	test("dnd5e edits HP while dead or unparseable states stay unavailable", () => {
		const state = { hp: 12, maxHp: 30, conditions: [], exhaustion: 0 };
		expect(
			dnd5eTokenBars.edit?.(state, "hp", { mode: "delta", amount: 3 }),
		).toEqual({
			value: 15,
			edit: { hpDelta: 3 },
		});
		expect(
			dnd5eTokenBars.edit?.(state, "hp", { mode: "absolute", value: 99 }),
		).toEqual({
			value: 30,
			edit: { hp: 30 },
		});
		expect(
			dnd5eTokenBars.edit?.(state, "hp", { mode: "delta", amount: -99 }),
		).toEqual({
			value: 0,
			edit: { hpDelta: -99 },
		});
		expect(
			dnd5eTokenBars.edit?.(state, "tempHp", { mode: "absolute", value: 0 }),
		).toBeNull();
		const dead = dnd5e.SessionState.parse({
			...state,
			tempHp: 0,
			deathSaves: { successes: 0, failures: 3, stable: false, dead: true },
			hitDice: 0,
			maxHitDice: 1,
			spellSlots: [],
			maxSpellSlots: [],
			resources: {},
		});
		expect(
			dnd5eTokenBars.edit?.(dead, "hp", { mode: "absolute", value: 5 }),
		).toBeNull();
	});
});

describe("GM token HUD resource quick editor", () => {
	test("CoC7 relative and absolute edits preview then submit state:edit", () => {
		const h = mount();
		const trigger = h.getByRole("button", {
			name: "快速修改 HP（当前 12/15）",
		});
		fireEvent.click(trigger);
		const input = h.getByLabelText("HP 新值或相对量");
		expect(h.getByText("当前 HP 12/15")).toBeTruthy();
		expect(h.getByRole("button", { name: "完整状态编辑" })).toBeTruthy();
		expect(h.getByLabelText("编辑人物状态")).toBeTruthy();

		typeValue(input, "-3");
		expect(h.getByText("HP 12/15 → 9/15")).toBeTruthy();
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toEqual([
			{
				type: "state:edit",
				payload: { characterId: "A", edit: { hpDelta: -3 } },
			},
		]);
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();

		fireEvent.click(trigger);
		typeValue(h.getByLabelText("HP 新值或相对量"), "9");
		fireEvent.click(h.getByRole("button", { name: "应用" }));
		expect(commands.at(-1)).toEqual({
			type: "state:edit",
			payload: { characterId: "A", edit: { hp: 9 } },
		});
	});

	test("previews clamping, rejects invalid and unchanged input, and cancels with Esc", () => {
		const h = mount();
		const trigger = h.getByRole("button", {
			name: "快速修改 HP（当前 12/15）",
		});
		fireEvent.click(trigger);
		const input = h.getByLabelText("HP 新值或相对量");
		const apply = h.getByRole("button", { name: "应用" }) as HTMLButtonElement;

		typeValue(input, "abc");
		expect(h.getByText("请输入精确整数，如 9、+2 或 -3")).toBeTruthy();
		expect(apply.disabled).toBe(true);
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toHaveLength(0);

		typeValue(input, "12");
		expect(h.getByText("HP 保持 12/15，未改变")).toBeTruthy();
		expect(apply.disabled).toBe(true);
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toHaveLength(0);

		typeValue(input, "+5");
		expect(h.getByText("HP 12/15 → 15/15（已按规则上下限处理）")).toBeTruthy();
		expect(apply.disabled).toBe(false);
		fireEvent.keyDown(input, { key: "Escape" });
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();
		expect(commands).toHaveLength(0);
	});

	test("dnd5r relative edit previews and sends original hpDelta without tempHp quick editing", () => {
		const h = mount({
			ruleId: "dnd5r",
			bars: ["hp", "tempHp"],
		});
		const trigger = h.getByRole("button", {
			name: "快速修改 HP（当前 12/30）",
		});
		fireEvent.click(trigger);
		const input = h.getByLabelText("HP 新值或相对量");
		typeValue(input, "-3");
		expect(h.getByText("HP 12/30 → 9/30")).toBeTruthy();
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toEqual([
			{
				type: "state:edit",
				payload: { characterId: "A", edit: { hpDelta: -3 } },
			},
		]);
		fireEvent.click(trigger);
		typeValue(h.getByLabelText("HP 新值或相对量"), "9");
		fireEvent.click(h.getByRole("button", { name: "应用" }));
		expect(commands.at(-1)).toEqual({
			type: "state:edit",
			payload: { characterId: "A", edit: { hp: 9 } },
		});
		expect(h.queryByTitle("点击编辑THP状态")).toBeTruthy();
		expect(h.queryByRole("button", { name: /快速修改 THP/ })).toBeNull();
	});

	test("keeps full state edit entry available from the quick editor", () => {
		const h = mount();
		fireEvent.click(
			h.getByRole("button", { name: "快速修改 HP（当前 12/15）" }),
		);
		fireEvent.click(h.getByRole("button", { name: "完整状态编辑" }));
		expect(h.onEditState).toHaveBeenCalledWith("tok-A", "A");
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();
	});

	test("handles disconnected state and send failures without closing or duplicating", () => {
		const h = mount({ connected: false });
		const errorSpy = spyOn(toast, "error").mockImplementation(() => "toast");
		fireEvent.click(
			h.getByRole("button", { name: "快速修改 HP（当前 12/15）" }),
		);
		const input = h.getByLabelText("HP 新值或相对量");
		const apply = h.getByRole("button", { name: "应用" }) as HTMLButtonElement;
		expect(h.getByText("尚未连接到团，恢复连接后才能修改")).toBeTruthy();
		expect(apply.disabled).toBe(true);
		typeValue(input, "-3");
		fireEvent.keyDown(input, { key: "Enter" });
		expect(errorSpy).toHaveBeenCalledWith("尚未连接到团");
		expect(commands).toHaveLength(0);
		expect(h.getByLabelText("HP 新值或相对量")).toBeTruthy();

		act(() => {
			usePlayStore.setState({ connected: true });
		});
		sendResult = null;
		expect(apply.disabled).toBe(false);
		fireEvent.keyDown(input, { key: "Enter", repeat: true });
		expect(commands).toHaveLength(0);
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toHaveLength(1);
		expect(h.getByLabelText("HP 新值或相对量")).toBeTruthy();
		expect(errorSpy).toHaveBeenCalledWith("尚未连接到团");

		sendResult = "cmd-2";
		fireEvent.keyDown(input, { key: "Enter" });
		expect(commands).toHaveLength(2);
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();
		errorSpy.mockRestore();
	});

	test("tracks state changes and clears stale selection without command leaks", () => {
		const h = mount();
		fireEvent.click(
			h.getByRole("button", { name: "快速修改 HP（当前 12/15）" }),
		);
		const input = h.getByLabelText("HP 新值或相对量");
		typeValue(input, "-3");
		expect(h.getByText("HP 12/15 → 9/15")).toBeTruthy();

		h.setState(cocState({ hp: 10 }));
		expect(h.getByText("HP 10/15 → 7/15")).toBeTruthy();
		fireEvent.keyDown(h.getByLabelText("HP 新值或相对量"), {
			key: "Enter",
		});
		expect(commands).toEqual([
			{
				type: "state:edit",
				payload: { characterId: "A", edit: { hpDelta: -3 } },
			},
		]);

		commands.length = 0;
		fireEvent.click(h.getByRole("button", { name: /快速修改 HP/ }));
		typeValue(h.getByLabelText("HP 新值或相对量"), "-3");
		h.setState({ nonsense: true });
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();
		expect(h.queryByRole("button", { name: /快速修改 HP/ })).toBeNull();
		expect(commands).toHaveLength(0);

		h.setState(cocState({ hp: 10 }));
		fireEvent.click(h.getByRole("button", { name: /快速修改 HP/ }));
		typeValue(h.getByLabelText("HP 新值或相对量"), "-3");
		act(() => {
			h.setTokens([makeToken("B", "B")]);
		});
		expect(h.queryByLabelText("HP 新值或相对量")).toBeNull();
		expect(commands).toHaveLength(0);
	});

	test("players, preview/module hosts and rules without edit capability get no quick editor", () => {
		const player = mount({ actor: PLAYER });
		expect(player.queryByRole("button", { name: /快速修改 HP/ })).toBeNull();
		expect(player.getByLabelText("当前资源").textContent).toContain("12/15");
		player.unmount();

		for (const hostKind of ["preview", "module"] as const) {
			const host = mount({ hostKind });
			expect(host.queryByRole("button", { name: /快速修改 HP/ })).toBeNull();
			host.unmount();
		}

		const unsupported = mount({
			ruleId: "coc7e",
			state: { nonsense: true },
		});
		expect(
			unsupported.queryByRole("button", { name: /快速修改 HP/ }),
		).toBeNull();
	});
});
