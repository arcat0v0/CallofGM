import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneActor,
	SnapshotCharacter,
	TokenData,
	type TurnTrackerView,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { Flame, ShieldAlert } from "lucide-react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import { qualityProfile } from "../src/features/map/engine/quality";
import { createSessionMapHost } from "../src/features/map/host/session-host";
import { TokenHudHost } from "../src/features/map/hud/token-hud-host";
import {
	batchToggleStatus,
	clampElevation,
	stepElevation,
	updateTokens,
} from "../src/features/map/hud/token-updates";
import {
	MapSessionProvider,
	type MapSession,
} from "../src/features/map/map-session";
import {
	createScenePermissions,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { coc7eComponent } from "../src/rules/coc7e/component";
import { registerRuleComponent } from "../src/rules/registry";
import { usePlayStore } from "../src/stores/play-store";

const TEST_RULE_ID = "test-fast-hud-rule";
const originalMatchMedia = window.matchMedia;

function registerTestRule() {
	registerRuleComponent({
		...coc7eComponent,
		metadata: { ...coc7eComponent.metadata, id: TEST_RULE_ID },
		tokenBars: {
			fields: () => [
				{ key: "hp", label: "HP", tone: "danger" },
				{ key: "mp", label: "MP", tone: "info" },
			],
			defaultKeys: () => ["hp"],
			read: (state, key) => {
				if (!state || typeof state !== "object") return null;
				const record = state as Record<string, { current: number; max: number } | undefined>;
				const value = record[key];
				return value ? { current: value.current, max: value.max } : null;
			},
		},
		statusEffects: {
			list: () => [
				{ id: "burning", label: "燃烧", icon: Flame, tone: "danger" },
				{ id: "stunned", label: "昏迷", icon: ShieldAlert, tone: "warning" },
			],
			activeIds: (state) => {
				if (!state || typeof state !== "object") return [];
				const flags = (state as { activeStatuses?: string[] }).activeStatuses;
				return Array.isArray(flags) ? flags : [];
			},
		},
		turnTrackerControls: ({ isGm, view }) => (
			<div data-testid="fast-hud-turn-controls">
				{isGm ? "gm" : "viewer"}:{view?.active ? "active" : "idle"}
			</div>
		),
	});
}

function makeCharacter(
	id: string,
	options: {
		kind?: "pc" | "npc";
		state?: unknown;
		publicState?: unknown;
		sheet?: unknown;
	} = {},
) {
	return SnapshotCharacter.parse({
		characterId: id,
		name: `角色${id}`,
		kind: options.kind ?? "pc",
		sheet: options.sheet === undefined ? {} : options.sheet,
		ruleId: TEST_RULE_ID,
		state: options.state ?? null,
		publicState: options.publicState ?? null,
		currentExpressionKey: null,
		claim: null,
	});
}

function makeToken(id: string, overrides: Partial<TokenDoc> = {}): TokenDoc {
	return {
		...TokenData.parse({
			x: 200,
			y: 200,
			name: `棋子${id}`,
			characterId: id,
			rotation: 90,
			elevation: 0,
			bars: ["hp"],
			displayBars: "always",
		}),
		id,
		sort: 0,
		hidden: false,
		createdBy: null,
		...overrides,
	};
}

function setupHarness(options: {
	actor?: SceneActor;
	hostKind?: "session" | "module";
	tokens?: TokenDoc[];
	selection?: string[];
	turnTracker?: TurnTrackerView | null;
	sessionStatus?: "waiting" | "preparing" | "active" | "ended";
	canSeeWorld?: (point: { x: number; y: number }) => boolean;
	failUpdate?: boolean;
	screen?: { width: number; height: number };
} = {}) {
	const actor: SceneActor = options.actor ?? {
		isGm: true,
		userId: "gm",
		seatRole: null,
		characterId: null,
	};
	const hostKind = options.hostKind ?? "session";
	const events = new TypedEmitter<MapEngineEvents>();
	const changes = new Set<(change: SceneDocStoreChange) => void>();
	const updates: Array<unknown[]> = [];
	const focusCalls: Array<{ point: unknown; options: unknown }> = [];
	const commandErrors: unknown[] = [];

	const tokens = options.tokens ?? [
		makeToken("A", {
			x: 200,
			y: 200,
			ownerUserIds: ["player-1"],
			statusIds: ["burning"],
			elevation: 10,
		}),
		makeToken("B", {
			x: 400,
			y: 200,
			statusIds: ["stunned"],
			elevation: 5,
		}),
		makeToken("C", {
			x: 600,
			y: 200,
			characterId: null,
			name: "箱子",
			bars: [],
		}),
	];

	usePlayStore.setState({
		sessionId: "sess-1",
		ruleId: TEST_RULE_ID,
		status: options.sessionStatus ?? "active",
		turnTracker: options.turnTracker ?? null,
		viewer: {
			isGm: actor.isGm,
			seatRole: actor.seatRole,
			holderKind: actor.userId ? "user" : null,
			holderId: actor.userId,
		},
		characters: [
			makeCharacter("A", {
				kind: "pc",
				state: { hp: { current: 12, max: 15 }, mp: { current: 8, max: 10 } },
			}),
			makeCharacter("B", {
				kind: "npc",
				state: actor.isGm ? { hp: { current: 20, max: 30 } } : null,
				publicState: null,
				sheet: actor.isGm ? {} : null,
			}),
		],
	});

	let selection = options.selection ?? ["A"];
	let targets: string[] = [];
	const config = defaultMapConfig({
		grid: {
			type: "square",
			size: 100,
			distance: 5,
			units: "m",
			color: "#000000",
			alpha: 0.4,
			offsetX: 0,
			offsetY: 0,
		},
	});
	const screen = options.screen ?? { width: 960, height: 640 };

	const engine = {
		events,
		toolMode: "select" as const,
		config,
		getSelection: () => selection,
		setSelection: (ids: string[]) => {
			selection = ids;
			events.emit("selection", { ids });
		},
		getTargets: () => targets,
		setTargets: (ids: string[]) => {
			targets = ids;
			events.emit("targets", { ids });
		},
		toggleTarget: (id: string) => {
			targets = targets.includes(id)
				? targets.filter((entry) => entry !== id)
				: [...targets, id];
			events.emit("targets", { ids: targets });
		},
		getHiddenLayers: () => [],
		getVisibleVision: () => ({}),
		isTokenConcealed: () => false,
		canSeeWorld: options.canSeeWorld ?? (() => true),
		focusOn: (point: unknown, opts: unknown) => focusCalls.push({ point, options: opts }),
		reportCommandError: (error: unknown) => {
			commandErrors.push(error);
			events.emit("command-error", {
				error: error instanceof Error ? error : new Error(String(error)),
			});
		},
		viewInfo: () => ({
			screen,
			visible: { x: 0, y: 0, width: screen.width, height: screen.height },
			view: { center: { x: 300, y: 200 }, scale: 1 },
			resolution: 1,
			quality: qualityProfile("high"),
		}),
	};

	const store = {
		kind: hostKind,
		getDoc: (_collection: string, id: string) =>
			tokens.find((token) => token.id === id),
		getDocs: (collection: string) => (collection === "tokens" ? tokens : []),
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			changes.add(listener);
			return () => changes.delete(listener);
		},
		update: async (_collection: string, patches: Array<Record<string, unknown>>) => {
			if (options.failUpdate) {
				throw new Error("SERVER_REJECTED");
			}
			updates.push(patches);
			for (const patch of patches) {
				const target = tokens.find((token) => token.id === patch.id);
				if (target) {
					Object.assign(target, patch);
				}
			}
			act(() => {
				for (const listener of [...changes]) {
					listener({
						type: "docs",
						collection: "tokens",
						added: [],
						updated: tokens,
						removedIds: [],
					});
				}
			});
		},
		remove: async () => {},
		permissions: createScenePermissions(actor, { allowPlayerDrawings: true }),
	};

	const emptyCharacters: readonly SnapshotCharacter[] = [];
	const host =
		hostKind === "session"
			? createSessionMapHost()
			: {
					...createSessionMapHost(),
					kind: "module" as const,
					characters: {
						get: () => emptyCharacters,
						subscribe: () => () => undefined,
					},
				};

	const session = { engine, store, host } as unknown as MapSession;
	const view = render(
		<MapSessionProvider value={session}>
			<TokenHudHost />
		</MapSessionProvider>,
	);

	return {
		view,
		session,
		events,
		updates,
		focusCalls,
		commandErrors,
		tokens,
		select: (ids: string[]) => act(() => engine.setSelection(ids)),
	};
}

beforeEach(() => {
	registerTestRule();
	usePlayStore.getState().reset();
});

afterEach(() => {
	cleanup();
	window.matchMedia = originalMatchMedia;
	usePlayStore.getState().reset();
});

describe("token-updates helpers", () => {
	test("clamps and steps elevation safely and rejects non-finite input", () => {
		expect(clampElevation(Number.NaN)).toBe(0);
		expect(clampElevation(Number.POSITIVE_INFINITY)).toBe(0);
		expect(clampElevation(25000)).toBe(10000);
		expect(clampElevation(-25000)).toBe(-10000);
		expect(stepElevation(0.1, 0.2)).toBe(0.3);
		expect(stepElevation(-5, 5)).toBe(0);
		expect(stepElevation(10, Number.NaN)).toBe(10);
	});

	test("batchToggleStatus adds or removes one status per token without overwriting unrelated statuses", () => {
		const a = makeToken("A", { statusIds: ["burning"] });
		const b = makeToken("B", { statusIds: ["stunned"] });
		const addBurning = batchToggleStatus([a, b], "burning", 24);
		expect(addBurning(a)).toEqual({ statusIds: ["burning"] });
		expect(addBurning(b)).toEqual({ statusIds: ["stunned", "burning"] });

		const bothHave = [
			makeToken("A", { statusIds: ["burning", "prone"] }),
			makeToken("B", { statusIds: ["stunned", "burning"] }),
		];
		const removeBurning = batchToggleStatus(bothHave, "burning", 24);
		expect(removeBurning(bothHave[0]!)).toEqual({ statusIds: ["prone"] });
		expect(removeBurning(bothHave[1]!)).toEqual({ statusIds: ["stunned"] });
	});

	test("updateTokens reports failure and returns false when store rejects", async () => {
		const reportCommandError = mock(() => {});
		const session = {
			engine: { reportCommandError },
			store: {
				permissions: createScenePermissions(
					{ isGm: true, userId: "gm", seatRole: null, characterId: null },
					{ allowPlayerDrawings: true },
				),
				update: async () => {
					throw new Error("boom");
				},
			},
		} as unknown as MapSession;
		const ok = await updateTokens(session, [makeToken("A")], { hidden: true });
		expect(ok).toBe(false);
		expect(reportCommandError).toHaveBeenCalledTimes(1);
	});
});

describe("P1 Token HUD combat & high-frequency enhancements", () => {
	test("GM desktop HUD shows live resource bars, quick elevation/status/hide/lock toggles, and batch relative operations", async () => {
		const h = setupHarness();

		// Live resource bar summary visible and clickable by GM to open state editor
		const bars = h.view.getByLabelText("当前资源");
		expect(bars.textContent).toContain("HP");
		expect(bars.textContent).toContain("12/15");

		// Quick hide & lock toggles work directly from collapsed bar
		fireEvent.click(h.view.getByLabelText("隐藏棋子"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", hidden: true }]);
		expect(h.view.getByLabelText("显示棋子")).toBeTruthy();

		fireEvent.click(h.view.getByLabelText("锁定位置"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", locked: true }]);

		// Quick elevation popover steps +5m and resets to 0
		fireEvent.click(h.view.getByLabelText("快捷高度"));
		fireEvent.click(h.view.getByLabelText("升高高度"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", elevation: 15 }]);
		fireEvent.click(h.view.getByLabelText("高度归零"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", elevation: 0 }]);

		// Quick status popover toggles status & Escape inside popover does NOT deselect token
		fireEvent.click(h.view.getByLabelText("快捷状态"));
		const stunChip = h.view.getByRole("button", { name: "昏迷" });
		fireEvent.keyDown(stunChip, { key: "Escape" });
		expect(h.session.engine.getSelection()).toEqual(["A"]);
		fireEvent.click(h.view.getByLabelText("快捷状态"));
		fireEvent.click(h.view.getByRole("button", { name: "昏迷" }));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", statusIds: ["burning", "stunned"] }]);

		// Multi-select batch elevation step preserves per-token height difference & batch status preserves individual statuses
		h.select(["A", "B"]);
		fireEvent.click(h.view.getByRole("button", { name: "属性" }));
		fireEvent.click(h.view.getByLabelText("升高高度"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([
			{ id: "A", elevation: 5 },
			{ id: "B", elevation: 10 },
		]);
		fireEvent.click(h.view.getByLabelText("朝向归零"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([
			{ id: "A", rotation: 0 },
			{ id: "B", rotation: 0 },
		]);

		// Batch status toggle on Display tab: A has [burning, stunned], B has [stunned] -> clicking burning adds it to B without wiping stunned
		const displayTab = h.view.getByRole("tab", { name: "显示" });
		fireEvent.mouseDown(displayTab, { button: 0 });
		fireEvent.click(displayTab);
		fireEvent.click(h.view.getByRole("button", { name: "燃烧" }));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([
			{ id: "A", statusIds: ["burning", "stunned"] },
			{ id: "B", statusIds: ["stunned", "burning"] },
		]);
	});

	test("combat linkage shows acting/order badges, locates visible active combatant, opens TurnTrackerPanel, and closes when session ends", () => {
		const turnView: TurnTrackerView = {
			mode: "initiative",
			round: 1,
			active: true,
			combatants: [
				{
					id: "cb-a",
					characterId: "A",
					tokenId: null,
					name: "角色A",
					kind: "pc",
					hidden: false,
					acting: false,
					order: 14,
					badges: [],
				},
				{
					id: "cb-b",
					characterId: "B",
					tokenId: null,
					name: "角色B",
					kind: "npc",
					hidden: false,
					acting: true,
					order: 18,
					badges: [],
				},
			],
		};
		const h = setupHarness({ turnTracker: turnView, selection: ["A"] });

		// Shows initiative order badge on collapsed bar
		expect(h.view.getByText("顺序 14")).toBeTruthy();

		// Clicking locate active combatant pans to B's center (450, 250)
		fireEvent.click(h.view.getByLabelText("定位当前行动者"));
		expect(h.focusCalls).toHaveLength(1);
		expect(h.focusCalls[0]?.point).toEqual({ x: 450, y: 250 });

		// Clicking open turn tracker opens TurnTrackerPanel dialog with rule controls
		fireEvent.click(h.view.getByLabelText("打开战斗追踪"));
		const dialog = h.view.getByRole("dialog");
		expect(within(dialog).getByTestId("fast-hud-turn-controls").textContent).toBe("gm:active");

		// Ending session automatically closes the turn tracker overlay
		act(() => usePlayStore.setState({ status: "ended" }));
		expect(h.view.queryByRole("dialog")).toBeNull();
	});

	test("handles unlinked token cleanly and reports failed store updates without crashing", async () => {
		const h = setupHarness({ selection: ["C"], failUpdate: true });
		expect(h.view.queryByLabelText("当前资源")).toBeNull();
		expect(h.view.queryByLabelText("打开人物卡")).toBeNull();
		expect(h.view.queryByLabelText("编辑人物状态")).toBeNull();

		fireEvent.click(h.view.getByLabelText("隐藏棋子"));
		await Promise.resolve();
		expect(h.commandErrors).toHaveLength(1);

		fireEvent.click(h.view.getByRole("button", { name: "属性" }));
		expect(h.view.getByText("未关联人物卡，仅支持调整棋子属性")).toBeTruthy();
	});

	test("enforces player locked/hidden-bar boundaries and OB read-only combat visibility", () => {
		const turnView: TurnTrackerView = {
			mode: "initiative",
			round: 1,
			active: true,
			combatants: [
				{
					id: "cb-b",
					characterId: "B",
					tokenId: null,
					name: "暗影",
					kind: "npc",
					hidden: false,
					acting: true,
					order: 20,
					badges: [],
				},
			],
		};

		// Player selecting own LOCKED token while acting enemy B is hidden
		const lockedPlayer = setupHarness({
			actor: { isGm: false, userId: "player-1", seatRole: "pc", characterId: "A" },
			tokens: [
				makeToken("A", { ownerUserIds: ["player-1"], locked: true, displayBars: "owner" }),
				makeToken("B", { hidden: true, displayBars: "owner" }),
			],
			selection: ["A"],
			turnTracker: turnView,
		});
		expect(lockedPlayer.view.getByLabelText("已锁定")).toBeTruthy();
		expect(lockedPlayer.view.queryByLabelText("顺时针转 45 度")).toBeNull();
		expect(lockedPlayer.view.queryByLabelText("隐藏棋子")).toBeNull();
		expect(lockedPlayer.view.queryByLabelText("快捷高度")).toBeNull();
		expect(lockedPlayer.view.queryByLabelText("快捷状态")).toBeNull();
		// Acting enemy B is hidden -> player MUST NOT get locate-active-turn button
		expect(lockedPlayer.view.queryByLabelText("定位当前行动者")).toBeNull();
		// Own bars visible as read-only span (not editable button)
		const bars = lockedPlayer.view.getByLabelText("当前资源");
		expect(bars.textContent).toContain("12/15");
		expect(within(bars).queryByRole("button")).toBeNull();
		// Active combat tracker still accessible to player
		expect(lockedPlayer.view.getByLabelText("打开战斗追踪")).toBeTruthy();
		lockedPlayer.view.unmount();

		// OB viewer: read-only, no rotate/edit controls, can locate visible combatant
		const obHarness = setupHarness({
			actor: { isGm: false, userId: "ob-1", seatRole: "ob", characterId: null },
			tokens: [
				makeToken("A", { displayBars: "owner" }),
				makeToken("B", { hidden: false, displayBars: "always" }),
			],
			selection: ["A"],
			turnTracker: turnView,
		});
		expect(obHarness.view.queryByLabelText("当前资源")).toBeNull();
		expect(obHarness.view.queryByLabelText("顺时针转 45 度")).toBeNull();
		expect(obHarness.view.queryByLabelText("编辑人物状态")).toBeNull();
		expect(obHarness.view.getByLabelText("定位当前行动者")).toBeTruthy();
		expect(obHarness.view.getByLabelText("打开战斗追踪")).toBeTruthy();
	});

	test("module editor omits session-only combat controls while retaining GM fast controls", () => {
		const h = setupHarness({
			hostKind: "module",
			turnTracker: {
				mode: "initiative",
				round: 1,
				active: true,
				combatants: [],
			},
			selection: ["A"],
		});
		expect(h.view.queryByLabelText("打开战斗追踪")).toBeNull();
		expect(h.view.queryByLabelText("定位当前行动者")).toBeNull();
		expect(h.view.getByLabelText("隐藏棋子")).toBeTruthy();
		expect(h.view.getByLabelText("快捷高度")).toBeTruthy();
	});

	test("touch ring menu on narrow screen exposes combat, hidden toggle, and properties panel", async () => {
		window.matchMedia = (query) => {
			const media = originalMatchMedia.call(window, query);
			if (query === "(pointer: coarse)" || query === "(max-width: 639px)") {
				Object.defineProperty(media, "matches", { value: true });
			}
			return media;
		};
		const h = setupHarness({
			screen: { width: 360, height: 640 },
			selection: ["A"],
		});

		// Long-press near edge opens ring menu clamped inside 360x640
		act(() =>
			h.events.emit("token-menu", { tokenId: "A", screen: { x: 20, y: 20 } }),
		);
		const menu = h.view.getByRole("menu", { name: "Token 快捷菜单" });
		expect(within(menu).getByLabelText("战斗追踪")).toBeTruthy();
		expect(within(menu).getByLabelText("隐藏棋子")).toBeTruthy();
		expect(within(menu).getByLabelText("更多属性")).toBeTruthy();

		// Tap hidden toggle in ring menu
		fireEvent.click(within(menu).getByLabelText("隐藏棋子"));
		await Promise.resolve();
		expect(h.updates.at(-1)).toEqual([{ id: "A", hidden: true }]);

		// Reopen ring menu -> tap properties -> expands TokenHud even on coarse pointer
		act(() =>
			h.events.emit("token-menu", { tokenId: "A", screen: { x: 180, y: 300 } }),
		);
		fireEvent.click(h.view.getByLabelText("更多属性"));
		expect(h.view.getByLabelText("Token 属性")).toBeTruthy();

		// Reopen ring menu -> tap combat -> opens TurnTracker drawer
		act(() =>
			h.events.emit("token-menu", { tokenId: "A", screen: { x: 180, y: 300 } }),
		);
		fireEvent.click(h.view.getByLabelText("战斗追踪"));
		expect(h.view.getByTestId("fast-hud-turn-controls")).toBeTruthy();
	});
});
