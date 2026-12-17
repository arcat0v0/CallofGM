import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type { coc7e, SnapshotCharacter, TurnTrackerView } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";

const sent: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd";
	},
}));

const { Coc7eTurnTrackerControls } = await import(
	"../src/rules/coc7e/encounter-controls"
);

const characters = ["a", "b", "g"].map(
	(id): SnapshotCharacter =>
		({
			characterId: id,
			name: id === "g" ? "枪手" : `调查员${id}`,
			kind: id === "g" ? "npc" : "pc",
			ruleId: "coc7e",
			currentExpressionKey: null,
			state: null,
			portraits: [],
			claim: null,
			sheet: null,
		}) as SnapshotCharacter,
);

const encounter: coc7e.Coc7eEncounterState = {
	round: 1,
	turnIndex: 0,
	combatants: [
		{
			characterId: "a",
			name: "调查员a",
			kind: "pc",
			dex: 60,
			firearmReady: false,
			hidden: false,
		},
	],
};

const view: TurnTrackerView = {
	mode: "dex-order",
	round: 1,
	active: true,
	combatants: [],
};

describe("Coc7eTurnTrackerControls", () => {
	beforeEach(() => {
		sent.length = 0;
	});
	afterEach(cleanup);

	test("players get no controls", () => {
		const panel = render(
			<Coc7eTurnTrackerControls
				view={view}
				isGm={false}
				characters={characters}
				ownCharacterIds={["a"]}
				ruleState={encounter}
			/>,
		);
		expect(panel.container.textContent).toBe("");
	});

	test("GM starts a fight with the selected participants", () => {
		const panel = render(
			<Coc7eTurnTrackerControls
				view={null}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={null}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /开始战斗/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "encounter-start",
				input: { characterIds: ["a", "b"] },
			},
		});
	});

	test("GM manages a running fight", () => {
		const panel = render(
			<Coc7eTurnTrackerControls
				view={view}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={encounter}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /下一位/ }));
		expect(sent.at(-1)?.payload).toEqual({ action: "encounter-next" });
		fireEvent.click(panel.getByRole("button", { name: /持枪就绪/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-set-firearm",
			characterId: "a",
			input: { ready: true },
		});
		fireEvent.click(panel.getByRole("button", { name: /对玩家隐藏/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-hide",
			characterId: "a",
			input: { hidden: true },
		});
		fireEvent.click(panel.getByRole("button", { name: /加入战斗/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-add",
			characterId: "b",
		});
		fireEvent.click(panel.getByRole("button", { name: /移出战斗/ }));
		expect(sent.at(-1)?.payload).toEqual({
			action: "encounter-remove",
			characterId: "a",
		});
		const beforeEnd = sent.length;
		fireEvent.click(panel.getByRole("button", { name: /^结束战斗$/ }));
		expect(sent.length).toBe(beforeEnd);
		fireEvent.click(panel.getByRole("button", { name: /确认结束战斗/ }));
		expect(sent.at(-1)?.payload).toEqual({ action: "encounter-end" });
	});
});
