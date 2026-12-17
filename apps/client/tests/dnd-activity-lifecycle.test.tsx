import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import type { ChatMessage } from "@/features/chat/types";
import { DndActivityEvent as Dnd5eActivityEvent } from "@/rules/dnd5e/activity-event";
import { DndActivityEvent as Dnd5rActivityEvent } from "@/rules/dnd5r/activity-event";
import { usePlayStore } from "@/stores/play-store";

function makeRuleMessage(
	id: string,
	ruleId: "dnd5r" | "dnd5e",
	kind: string,
	payload: unknown,
): ChatMessage {
	const seq = Number(id.replace(/\D/g, "")) || 1;
	return {
		id,
		eventId: seq,
		sortKey: seq,
		speakerName: "",
		speakerRoleLabel: "",
		avatarInitials: "",
		avatarBg: "",
		avatarFg: "",
		time: "12:00",
		body: "",
		tone: "ooc",
		isSystem: true,
		ruleEvent: { ruleId, kind, payload },
	};
}

afterEach(() => {
	cleanup();
	usePlayStore.setState({ messages: [] });
});

describe("D&D activity reaction feedback lifecycle", () => {
	test("dnd5r separates pre-reaction and resolution cards, shows cost once, and updates pending status by windowId on live/reconnect", () => {
		const initialPayload = {
			actor: "Archer",
			entry: "Longbow",
			activity: "shoot",
			type: "attack" as const,
			automated: true,
			stage: "initial" as const,
			ammoSpent: { name: "Arrows", amount: 1, remaining: 19 },
			attacks: [
				{
					characterId: "mage",
					name: "Mage",
					rolls: [13],
					total: 18,
					hit: true,
					critical: false,
				},
			],
			rolls: [{ type: "piercing" as const, dice: [4], total: 8 }],
			requests: [],
			resolved: [
				{
					characterId: "mage",
					name: "Mage",
					pending: true,
					windowId: "win-1",
				},
			],
		};

		const resolutionPayload = {
			actor: "Archer",
			entry: "Longbow",
			activity: "shoot",
			type: "attack" as const,
			automated: true,
			stage: "resolution" as const,
			reactionWindowId: "win-1",
			// Even if an older/defensive payload still carries costs, resolution card must not display them again
			ammoSpent: { name: "Arrows", amount: 1, remaining: 19 },
			slotLevel: 1,
			attacks: [
				{
					characterId: "mage",
					name: "Mage",
					rolls: [13],
					total: 18,
					hit: false,
					critical: false,
				},
			],
			rolls: [{ type: "piercing" as const, dice: [4], total: 8 }],
			requests: [],
			resolved: [
				{
					characterId: "mage",
					name: "Mage",
					damage: 0,
					windowId: "win-1",
					reaction: "护盾术",
				},
			],
		};

		// Before reaction settles: initial card shows pre-reaction badge, cost, rolls, pre-hit, and waiting
		usePlayStore.setState({
			messages: [makeRuleMessage("m1", "dnd5r", "activity-used", initialPayload)],
		});
		const initialView = render(
			<Dnd5rActivityEvent
				event={{ kind: "activity-used", payload: initialPayload }}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => undefined}
			/>,
		);
		expect(initialView.getByText("反应前")).toBeTruthy();
		expect(initialView.getByText("消耗 Arrows ×1（余 19）")).toBeTruthy();
		expect(initialView.getByText("13 → 18")).toBeTruthy();
		expect(initialView.getByText("反应前命中")).toBeTruthy();
		expect(initialView.getByText("等待反应")).toBeTruthy();

		// After reaction settles (simulating live update or reconnect replay with both cards + closed event)
		cleanup();
		usePlayStore.setState({
			messages: [
				makeRuleMessage("m1", "dnd5r", "activity-used", initialPayload),
				makeRuleMessage("m2", "dnd5r", "activity-used", resolutionPayload),
				makeRuleMessage("m3", "dnd5r", "automation-window-closed", { id: "win-1" }),
			],
		});

		const replay = render(
			<div>
				<div data-testid="card-initial">
					<Dnd5rActivityEvent
						event={{ kind: "activity-used", payload: initialPayload }}
						isGm={false}
						results={new Map()}
						pendingIds={new Set()}
						respond={() => undefined}
					/>
				</div>
				<div data-testid="card-resolution">
					<Dnd5rActivityEvent
						event={{ kind: "activity-used", payload: resolutionPayload }}
						isGm={false}
						results={new Map()}
						pendingIds={new Set()}
						respond={() => undefined}
					/>
				</div>
			</div>,
		);

		const initialBox = within(replay.getByTestId("card-initial"));
		expect(initialBox.getByText("反应前")).toBeTruthy();
		expect(initialBox.getByText("消耗 Arrows ×1（余 19）")).toBeTruthy();
		expect(initialBox.getByText("反应已结算")).toBeTruthy();
		expect(initialBox.queryByText("等待反应")).toBeNull();

		const resolutionBox = within(replay.getByTestId("card-resolution"));
		expect(resolutionBox.getByText("反应结算")).toBeTruthy();
		expect(resolutionBox.getByText("未命中")).toBeTruthy();
		expect(resolutionBox.getByText("护盾术")).toBeTruthy();
		expect(resolutionBox.getByText("已应用伤害 0")).toBeTruthy();
		expect(resolutionBox.queryByText("消耗 Arrows ×1（余 19）")).toBeNull();
		expect(resolutionBox.queryByText("1 环法术位")).toBeNull();
		expect(resolutionBox.queryByText("13 → 18")).toBeNull();
		expect(resolutionBox.queryByText(/穿刺/)).toBeNull();

		// Across the entire history, cost is displayed exactly once
		expect(replay.getAllByText("消耗 Arrows ×1（余 19）")).toHaveLength(1);
	});

	test("settling one target window does not affect another unresolved target even with identical names", () => {
		const multiTargetInitial = {
			actor: "Archer",
			entry: "Longbow",
			activity: "shoot",
			type: "attack" as const,
			automated: true,
			stage: "initial" as const,
			ammoSpent: { name: "Arrows", amount: 2, remaining: 18 },
			attacks: [
				{
					characterId: "guard-1",
					name: "Guard",
					rolls: [14],
					total: 19,
					hit: true,
					critical: false,
				},
				{
					characterId: "guard-2",
					name: "Guard",
					rolls: [12],
					total: 17,
					hit: true,
					critical: false,
				},
			],
			rolls: [{ type: "piercing" as const, dice: [5], total: 9 }],
			requests: [],
			resolved: [
				{
					characterId: "guard-1",
					name: "Guard",
					pending: true,
					windowId: "win-guard-1",
				},
				{
					characterId: "guard-2",
					name: "Guard",
					pending: true,
					windowId: "win-guard-2",
				},
			],
		};

		usePlayStore.setState({
			messages: [
				makeRuleMessage("m1", "dnd5r", "activity-used", multiTargetInitial),
				makeRuleMessage("m2", "dnd5r", "automation-window-closed", {
					id: "win-guard-1",
				}),
			],
		});

		const view = render(
			<Dnd5rActivityEvent
				event={{ kind: "activity-used", payload: multiTargetInitial }}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => undefined}
			/>,
		);

		expect(view.getAllByText("反应已结算")).toHaveLength(1);
		expect(view.getAllByText("等待反应")).toHaveLength(1);
	});

	test("legacy history without windowId never guesses pairing by name or time", () => {
		const legacyInitial = {
			actor: "Archer",
			entry: "Longbow",
			activity: "shoot",
			type: "attack" as const,
			automated: true,
			ammoSpent: { name: "Arrows", amount: 1, remaining: 19 },
			attacks: [
				{
					characterId: "mage",
					name: "Mage",
					rolls: [13],
					total: 18,
					hit: true,
					critical: false,
				},
			],
			rolls: [{ type: "piercing" as const, dice: [4], total: 8 }],
			requests: [],
			resolved: [{ characterId: "mage", name: "Mage", pending: true }],
		};

		const unrelatedClosed = makeRuleMessage(
			"m2",
			"dnd5r",
			"automation-window-closed",
			{ id: "win-other" },
		);
		const laterResolutionSameActorAndTarget = makeRuleMessage(
			"m3",
			"dnd5r",
			"activity-used",
			{
				...legacyInitial,
				stage: "resolution",
				reactionWindowId: "win-other",
				resolved: [{ characterId: "mage", name: "Mage", damage: 0, reaction: "护盾术" }],
			},
		);

		usePlayStore.setState({
			messages: [
				makeRuleMessage("m1", "dnd5r", "activity-used", legacyInitial),
				unrelatedClosed,
				laterResolutionSameActorAndTarget,
			],
		});

		const view = render(
			<Dnd5rActivityEvent
				event={{ kind: "activity-used", payload: legacyInitial }}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => undefined}
			/>,
		);

		expect(view.getByText("反应前")).toBeTruthy();
		expect(view.getByText("等待反应")).toBeTruthy();
		expect(view.queryByText("反应已结算")).toBeNull();
	});

	test("dnd5e shares the same pre-reaction / resolution lifecycle and cost-once behavior", () => {
		const initialPayload = {
			actor: "Wizard",
			entry: "Magic Missile",
			activity: "dart",
			type: "damage" as const,
			automated: true,
			stage: "initial" as const,
			slotLevel: 1,
			attacks: [],
			rolls: [{ type: "force" as const, dice: [4], total: 5 }],
			requests: [],
			resolved: [
				{
					characterId: "mage",
					name: "Mage",
					pending: true,
					windowId: "win-5e-1",
				},
				{
					characterId: "acolyte",
					name: "Acolyte",
					pending: true,
					windowId: "win-5e-2",
				},
			],
		};

		const resolutionPayload = {
			actor: "Wizard",
			entry: "Magic Missile",
			activity: "dart",
			type: "damage" as const,
			automated: true,
			stage: "resolution" as const,
			reactionWindowId: "win-5e-1",
			slotLevel: 1,
			attacks: [],
			rolls: [{ type: "force" as const, dice: [4], total: 5 }],
			requests: [],
			resolved: [
				{
					characterId: "mage",
					name: "Mage",
					damage: 0,
					windowId: "win-5e-1",
					reaction: "护盾术",
				},
			],
		};

		usePlayStore.setState({
			messages: [
				makeRuleMessage("m1", "dnd5e", "activity-used", initialPayload),
				makeRuleMessage("m2", "dnd5e", "activity-used", resolutionPayload),
			],
		});

		const view = render(
			<div>
				<div data-testid="e-initial">
					<Dnd5eActivityEvent
						event={{ kind: "activity-used", payload: initialPayload }}
						isGm={false}
						results={new Map()}
						pendingIds={new Set()}
						respond={() => undefined}
					/>
				</div>
				<div data-testid="e-resolution">
					<Dnd5eActivityEvent
						event={{ kind: "activity-used", payload: resolutionPayload }}
						isGm={false}
						results={new Map()}
						pendingIds={new Set()}
						respond={() => undefined}
					/>
				</div>
			</div>,
		);

		const initBox = within(view.getByTestId("e-initial"));
		expect(initBox.getByText("反应前")).toBeTruthy();
		expect(initBox.getByText("1 环法术位")).toBeTruthy();
		expect(initBox.getAllByText("反应已结算")).toHaveLength(1);
		expect(initBox.getAllByText("等待反应")).toHaveLength(1);

		const resBox = within(view.getByTestId("e-resolution"));
		expect(resBox.getByText("反应结算")).toBeTruthy();
		expect(resBox.getByText("护盾术")).toBeTruthy();
		expect(resBox.getByText("已应用伤害 0")).toBeTruthy();
		expect(resBox.queryByText("1 环法术位")).toBeNull();
		expect(resBox.queryByText(/力场/)).toBeNull();
	});
});
