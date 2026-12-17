import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	FogRevealData,
	TokenData,
	type TurnTrackerView,
} from "@cogm/shared";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { setActiveMapSession } from "../src/features/map/active-session";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import { TurnTrackerPanel } from "../src/features/turn-tracker/turn-tracker-panel";
import { coc7eComponent } from "../src/rules/coc7e/component";
import { dnd5rComponent } from "../src/rules/dnd5r/component";
import { registerRuleComponent } from "../src/rules/registry";
import { usePlayStore } from "../src/stores/play-store";

const view: TurnTrackerView = {
	mode: "test-order",
	round: 2,
	active: true,
	combatants: [
		{
			id: "a",
			characterId: "c-a",
			tokenId: null,
			name: "艾琳",
			kind: "pc",
			hidden: false,
			acting: false,
			order: 18,
			badges: ["已行动"],
		},
		{
			id: "b",
			characterId: "c-b",
			tokenId: null,
			name: "伏击者",
			kind: "npc",
			hidden: true,
			acting: true,
			order: 12,
			badges: [],
		},
	],
};

function snapshotFor(isGm: boolean, turnTracker: TurnTrackerView | null) {
	usePlayStore.getState().applySnapshot(
		{
			viewer: {
				isGm,
				seatRole: isGm ? null : "pc",
				holderKind: null,
				holderId: null,
			},
			session: {
				id: "s1",
				name: null,
				moduleId: "m1",
				moduleName: "模组",
				ruleId: "test-tracker",
				themeId: null,
				status: "active",
				phase: "free_discussion",
				currentSceneId: null,
				lastEventId: 0,
				settings: { sharePcSheets: true, obSeePcState: true, diceSkin: "olive", allowPlayerDrawings: true, shareCursors: true, showMapPortraits: false },
			},
			currentScene: null,
			characters: [],
			turnTracker,
			bgm: null,
			recentHistory: [],
			history: { beforeEventId: null, hasMore: false },
			visibleHandouts: [],
			pendingCheckRequests: [],
		},
		0,
	);
}

describe("TurnTrackerPanel", () => {
	beforeEach(() => {
		usePlayStore.getState().reset();
		registerRuleComponent({
			...coc7eComponent,
			metadata: { ...coc7eComponent.metadata, id: "test-tracker" },
			turnTrackerControls: ({ isGm, view: current }) => (
				<div data-testid="controls">
					{isGm ? "gm" : "player"}:{current?.mode ?? "none"}
				</div>
			),
		});
	});
	afterEach(cleanup);

	test("renders the server view, highlights the acting combatant and lets the rule add controls", () => {
		snapshotFor(true, view);
		const panel = render(<TurnTrackerPanel />);
		expect(panel.getByText("第 2 轮")).toBeTruthy();
		const items = within(panel.getByRole("list")).getAllByRole("listitem");
		expect(items.map((item) => item.textContent)).toEqual([
			expect.stringContaining("艾琳"),
			expect.stringContaining("伏击者"),
		]);
		expect(items[0]?.getAttribute("aria-current")).toBeNull();
		expect(items[1]?.getAttribute("aria-current")).toBe("true");
		expect(items[0]?.textContent).toContain("已行动");
		expect(items[1]?.getAttribute("data-hidden")).toBe("true");
		expect(panel.getByTestId("controls").textContent).toBe("gm:test-order");
	});

	test("shows the empty state when no turn order is running", () => {
		snapshotFor(false, null);
		const panel = render(<TurnTrackerPanel />);
		expect(panel.getByText("目前没有进行中的战斗。")).toBeTruthy();
		expect(panel.queryByRole("list")).toBeNull();
		expect(panel.getByTestId("controls").textContent).toBe("player:none");
	});

	test("rule:state-changed carries the audience-specific view into the store", () => {
		snapshotFor(false, null);
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			eventId: 5,
			type: "rule:state-changed",
			occurredAt: 1,
			payload: {
				ruleId: "test-tracker",
				state: { shown: true },
				turnTracker: view,
			},
		});
		expect(usePlayStore.getState().turnTracker).toEqual(view);
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			eventId: 6,
			type: "rule:state-changed",
			occurredAt: 2,
			payload: { ruleId: "test-tracker", state: null, turnTracker: null },
		});
		expect(usePlayStore.getState().turnTracker).toBeNull();
	});

	test("a rule without tracker controls still renders the view", () => {
		registerRuleComponent({
			...dnd5rComponent,
			metadata: { ...dnd5rComponent.metadata, id: "test-tracker" },
		});
		snapshotFor(false, view);
		const panel = render(<TurnTrackerPanel />);
		expect(panel.queryByTestId("controls")).toBeNull();
		expect(panel.getAllByRole("listitem")).toHaveLength(2);
	});

	test("团内显示地图时，点击在地图上有 token 的参战者让地图平移到它，没有 token 的不可点", () => {
		const events = new TypedEmitter<MapEngineEvents>();
		const focused: unknown[] = [];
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
		const tokens = [
			{
				...TokenData.parse({ x: 100, y: 200, width: 1, height: 1, name: "艾琳", characterId: "c-a" }),
				id: "t-a",
				sort: 0,
				hidden: false,
				createdBy: null,
			},
		];
		let closed = 0;
		setActiveMapSession({
			engine: {
				events,
				config,
				getHiddenLayers: () => [],
				getVisibleVision: () => ({}),
				isTokenConcealed: () => false,
				canSeeWorld: () => true,
				focusOn: (point: unknown) => {
					focused.push(point);
				},
			},
			store: {
				permissions: createScenePermissions(
					{ isGm: true, userId: "gm", seatRole: null, characterId: null },
					{ allowPlayerDrawings: true },
				),
				getDocs: (collection: string) => (collection === "tokens" ? tokens : []),
				subscribe: () => () => undefined,
			},
		} as never);
		try {
			snapshotFor(true, view);
			const panel = render(
				<TurnTrackerPanel
					onFocusToken={() => {
						closed += 1;
					}}
				/>,
			);
			const items = within(panel.getByRole("list")).getAllByRole("listitem");
			// 艾琳有 token：整行是按钮；伏击者没有：不是按钮
			const focusButton = within(items[0] as HTMLElement).getByRole("button", {
				name: /定位|艾琳/,
			});
			expect(within(items[1] as HTMLElement).queryByRole("button")).toBeNull();
			fireEvent.click(focusButton);
			expect(focused).toEqual([{ x: 150, y: 250 }]);
			expect(closed).toBe(1);
		} finally {
			cleanup();
			act(() => setActiveMapSession(null));
		}
	});

	test("没有地图会话（舞台场景）时参战者行不是按钮", () => {
		setActiveMapSession(null);
		snapshotFor(true, view);
		const panel = render(<TurnTrackerPanel />);
		expect(panel.queryAllByRole("button")).toEqual([]);
	});

	test("团内追踪列表遵守迷雾/视野可见性、单次渲染仅扫描一次且点击时复核并遵从减少动态效果", () => {
		const events = new TypedEmitter<MapEngineEvents>();
		const focused: Array<{ point: unknown; options: unknown }> = [];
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
			fog: { enabled: true },
		});
		const tokens = [
			{
				...TokenData.parse({ x: 100, y: 200, name: "艾琳", characterId: "c-a" }),
				id: "t-a",
				sort: 0,
				hidden: false,
				createdBy: null,
			},
			{
				...TokenData.parse({ x: 600, y: 200, name: "雾中敌人", characterId: "c-b" }),
				id: "t-b",
				sort: 0,
				hidden: false,
				createdBy: null,
			},
			{
				...TokenData.parse({ x: 120, y: 200, name: "隐藏伏兵", characterId: "c-c" }),
				id: "t-c",
				sort: 0,
				hidden: true,
				createdBy: null,
			},
		];
		const playerView: TurnTrackerView = {
			mode: "initiative",
			round: 1,
			active: true,
			combatants: [
				{
					id: "a",
					characterId: "c-a",
					tokenId: null,
					name: "艾琳",
					kind: "pc",
					hidden: false,
					acting: false,
					order: 18,
					badges: [],
				},
				{
					id: "b",
					characterId: "c-b",
					tokenId: null,
					name: "雾中敌人",
					kind: "npc",
					hidden: false,
					acting: true,
					order: 12,
					badges: [],
				},
				{
					id: "c",
					characterId: "c-c",
					tokenId: null,
					name: "隐藏伏兵",
					kind: "npc",
					hidden: false,
					acting: false,
					order: 10,
					badges: [],
				},
				{
					id: "d",
					characterId: "c-none",
					tokenId: null,
					name: "场外支援",
					kind: "npc",
					hidden: false,
					acting: false,
					order: 8,
					badges: [],
				},
			],
		};
		let renderCount = 0;
		registerRuleComponent({
			...coc7eComponent,
			metadata: { ...coc7eComponent.metadata, id: "test-tracker" },
			turnTrackerControls: () => {
				renderCount += 1;
				return <div data-testid="controls" />;
			},
		});
		let tokenReads = 0;
		let aVisible = true;
		let bVisible = false;
		let closed = 0;
		setActiveMapSession({
			engine: {
				events,
				config,
				getHiddenLayers: () => [],
				getVisibleVision: () => ({}),
				isTokenConcealed: (id: string) =>
					(id === "t-a" && !aVisible) || (id === "t-b" && !bVisible),
				canSeeWorld: () => true,
				focusOn: (point: unknown, options: unknown) => {
					focused.push({ point, options });
				},
			},
			store: {
				permissions: createScenePermissions(
					{ isGm: false, userId: "u1", seatRole: "pc", characterId: "c-a" },
					{ allowPlayerDrawings: true },
				),
				getDocs: (collection: string) => {
					if (collection === "tokens") {
						tokenReads += 1;
						return tokens;
					}
					// 仅揭开 t-a 所在区域的手动迷雾，t-b 仍在迷雾后
					return [
						{
							...FogRevealData.parse({
								mode: "reveal",
								polygon: [0, 0, 300, 0, 300, 400, 0, 400],
							}),
							id: "fog-1",
							sort: 0,
							hidden: false,
							createdBy: null,
						},
					];
				},
				subscribe: () => () => undefined,
			},
		} as never);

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
			snapshotFor(false, playerView);
			const panel = render(
				<TurnTrackerPanel
					onFocusToken={() => {
						closed += 1;
					}}
				/>,
			);
			// 区分 React 挂载渲染次数与逐行遍历：4 个参战者每次渲染仅扫描 1 次 tokens
			expect(renderCount).toBeGreaterThanOrEqual(1);
			expect(tokenReads).toBe(renderCount);
			expect(tokenReads).toBeLessThan(playerView.combatants.length);

			const items = within(panel.getByRole("list")).getAllByRole("listitem");
			// 可见的艾琳是按钮，迷雾后/隐藏/无棋子的参战者都不是按钮
			const aButton = within(items[0] as HTMLElement).getByRole("button");
			expect(within(items[1] as HTMLElement).queryByRole("button")).toBeNull();
			expect(within(items[2] as HTMLElement).queryByRole("button")).toBeNull();
			expect(within(items[3] as HTMLElement).queryByRole("button")).toBeNull();

			// 点击时复核：渲染后、点击前目标突然进入不可见状态 -> 拒绝定位且不关闭面板
			aVisible = false;
			fireEvent.click(aButton);
			expect(focused).toEqual([]);
			expect(closed).toBe(0);

			// 恢复可见后点击 -> 正常定位，且遵守 prefers-reduced-motion（animate: false）
			aVisible = true;
			fireEvent.click(aButton);
			expect(focused).toEqual([{ point: { x: 150, y: 250 }, options: { animate: false } }]);
			expect(closed).toBe(1);

			// 视野事件触发后只重算 1 次（不是按 4 行重复扫 4 次），艾琳隐身后按钮消失
			tokenReads = 0;
			aVisible = false;
			act(() => events.emit("vision", undefined));
			expect(tokenReads).toBe(1);
			expect(within(panel.getByRole("list")).queryAllByRole("button")).toEqual([]);
		} finally {
			window.matchMedia = originalMatchMedia;
			cleanup();
			act(() => setActiveMapSession(null));
		}
	});
});
