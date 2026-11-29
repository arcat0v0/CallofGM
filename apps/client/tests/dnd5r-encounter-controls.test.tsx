import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { dnd5r, SnapshotCharacter, TurnTrackerView } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";

const sent: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd";
	},
}));

const { DndTurnTrackerControls } = await import(
	"../src/rules/dnd5r/encounter-controls"
);

const characters = ["a", "b", "g"].map(
	(id): SnapshotCharacter =>
		({
			characterId: id,
			name: id === "g" ? "地精" : `角色${id}`,
			kind: id === "g" ? "npc" : "pc",
			ruleId: "dnd5r",
			currentExpressionKey: null,
			state: null,
			portraits: [],
			claim: null,
			sheet: null,
		}) as SnapshotCharacter,
);

const encounter: dnd5r.EncounterState = {
	round: 1,
	turnIndex: 0,
	combatants: [
		{
			characterId: "a",
			name: "角色a",
			kind: "pc",
			initiative: 18,
			dex: 14,
			hidden: false,
			delayed: false,
		},
		{
			characterId: "g",
			name: "地精",
			kind: "npc",
			initiative: 12,
			dex: 12,
			hidden: true,
			delayed: false,
		},
	],
};

const view: TurnTrackerView = {
	mode: "initiative",
	round: 1,
	active: true,
	combatants: [],
};

describe("DndTurnTrackerControls", () => {
	beforeEach(() => {
		sent.length = 0;
	});
	afterEach(cleanup);

	test("players get no controls", () => {
		const panel = render(
			<DndTurnTrackerControls
				view={view}
				isGm={false}
				characters={characters}
				ownCharacterIds={["a"]}
				ruleState={null}
			/>,
		);
		expect(panel.container.textContent).toBe("");
	});

	test("GM starts an encounter from the chosen participants", () => {
		const panel = render(
			<DndTurnTrackerControls
				view={null}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={null}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /开始遭遇/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "encounter-start",
				input: { characterIds: ["a", "b"] },
			},
		});
	});

	test("GM manages a running encounter: advance, hide, join and remove", () => {
		const panel = render(
			<DndTurnTrackerControls
				view={view}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={encounter}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /下一回合/ }));
		expect(sent.at(-1)?.payload).toEqual({ action: "encounter-next" });
		fireEvent.click(panel.getByRole("button", { name: /对玩家隐藏/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-hide",
			characterId: "a",
			input: { hidden: true },
		});
		fireEvent.click(panel.getByRole("button", { name: /延迟行动/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-delay",
			characterId: "a",
		});
		fireEvent.click(panel.getByRole("button", { name: /移出战斗/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-remove",
			characterId: "a",
		});
		// 角色 b 不在战斗中，可中途加入；先攻值留空时由服务端掷出
		fireEvent.click(panel.getByRole("button", { name: /加入战斗/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-add",
			characterId: "b",
		});
	});
});
