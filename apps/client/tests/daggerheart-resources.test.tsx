import { afterEach, expect, mock, test } from "bun:test";
import { daggerheart as dh, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ResourceControls } from "@/rules/daggerheart/resource-controls";

const send = mock(() => "command-id");
mock.module("@/lib/session-socket", () => ({ sendSessionCommand: send }));

afterEach(() => {
	cleanup();
	send.mockClear();
});

test("a player can apply damage to themselves with one optional armor slot", () => {
	const pc: SnapshotCharacter = {
		characterId: "pc1",
		ruleId: "daggerheart",
		name: "Scout",
		kind: "pc",
		claim: null,
		currentExpressionKey: null,
		portraits: [],
		sheet: dh.CharacterSheet.parse({ armorSlots: 1, hpSlots: 5 }),
		state: dh.SessionState.parse({
			hpSlots: 5,
			stressSlots: 6,
			maxHope: 6,
			armorSlots: 1,
			hpMarked: 0,
			stressMarked: 0,
			hope: 2,
			armorSlotsUsed: 0,
			conditions: [],
			temporaryTags: [],
			customConditions: [],
		}),
	};
	const view = render(
		<ResourceControls
			character={pc}
			characters={[pc]}
			gm={false}
			ruleState={null}
			onError={() => {}}
		/>,
	);
	fireEvent.click(view.getByRole("checkbox", { name: "标记 1 个护甲槽" }));
	fireEvent.click(view.getByRole("button", { name: "应用伤害" }));
	expect(send).toHaveBeenCalledWith("rule:action", {
		action: "apply-damage",
		characterId: "pc1",
		input: { amount: 1, type: "physical", direct: false, armor: true },
	});
	fireEvent.click(view.getByRole("checkbox", { name: "直接伤害" }));
	expect(view.queryByRole("checkbox", { name: "标记 1 个护甲槽" })).toBeNull();
	fireEvent.click(view.getByRole("button", { name: "应用伤害" }));
	expect(send).toHaveBeenLastCalledWith("rule:action", {
		action: "apply-damage",
		characterId: "pc1",
		input: { amount: 1, type: "physical", direct: true, armor: false },
	});
});
