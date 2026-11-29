import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { TurnTrackerView } from "@cogm/shared";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { setActiveMapSession } from "../src/features/map/active-session";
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
		const focused: unknown[] = [];
		const tokens = [
			{ id: "t-a", characterId: "c-a", x: 100, y: 200, width: 1, height: 1 },
		];
		let closed = 0;
		setActiveMapSession({
			engine: {
				config: { grid: { type: "square", size: 100, distance: 5, units: "ft", offsetX: 0, offsetY: 0 } },
				focusOn: (point: unknown) => {
					focused.push(point);
				},
			},
			store: {
				getDocs: () => tokens,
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
});
