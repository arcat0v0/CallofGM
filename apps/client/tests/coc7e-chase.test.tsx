import { afterEach, describe, expect, mock, test } from "bun:test";
import type { coc7e, SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

const sent: [string, unknown][] = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push([type, payload]);
		return "cmd-id";
	},
}));

const { Coc7eTurnTrackerControls } = await import(
	"../src/rules/coc7e/encounter-controls"
);

afterEach(() => {
	cleanup();
	sent.length = 0;
});

const characters: SnapshotCharacter[] = [
	{
		characterId: "pursuer-1",
		name: "追逐者",
		kind: "npc",
		sheet: null,
		state: null,
	} as unknown as SnapshotCharacter,
	{
		characterId: "prey-1",
		name: "逃者",
		kind: "pc",
		sheet: null,
		state: null,
	} as unknown as SnapshotCharacter,
];

const activeChase: coc7e.Coc7eChaseState = {
	id: "chase-1",
	name: "码头夜追",
	mode: "foot",
	phase: "active",
	round: 1,
	turnIndex: 1,
	startingGap: 2,
	startIndex: 0,
	locationCount: 7,
	allowFasterPrey: true,
	allowSlowerPursuer: true,
	locations: Array.from({ length: 9 }, (_, index) => ({
		index,
		name: index === 2 ? "木箱路障" : `地点 ${index + 1}`,
		kind: index === 2 ? "obstacle" : "normal",
		skillKey: index === 2 ? "dex" : undefined,
		difficulty: "regular",
		extraActionCost: 1,
		hidden: false,
	})),
	participants: [
		{
			characterId: "pursuer-1",
			name: "追逐者",
			kind: "npc",
			role: "pursuer",
			dex: 80,
			baseMov: 9,
			adjustedMov: 8,
			position: 1,
			actionsPerRound: 1,
			actionsRemaining: 0,
			cautiousBonusDice: 0,
			status: "active",
			hidden: false,
		},
		{
			characterId: "prey-1",
			name: "逃者",
			kind: "pc",
			role: "prey",
			dex: 60,
			baseMov: 8,
			adjustedMov: 9,
			position: 2,
			actionsPerRound: 2,
			actionsRemaining: 2,
			cautiousBonusDice: 1,
			status: "active",
			hidden: false,
		},
	],
};

describe("CoC 7e chase UI controls", () => {
	test("GM can open chase setup, see 9-slot track preview, and initialize chase", () => {
		const view = render(
			<Coc7eTurnTrackerControls
				view={null}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={null}
			/>,
		);

		fireEvent.click(view.getByRole("button", { name: "发起追逐" }));
		expect(view.getByText(/9 个位置/)).toBeTruthy();

		fireEvent.click(view.getByRole("button", { name: "初始化追逐" }));
		expect(sent).toHaveLength(1);
		expect(sent[0]?.[0]).toBe("rule:action");
		const payload = sent[0]?.[1] as { action: string; input: { locationCount: number; startingGap: number } };
		expect(payload.action).toBe("chase-init");
		expect(payload.input.locationCount).toBe(7);
		expect(payload.input.startingGap).toBe(2);
	});

	test("acting PC sees move/cautious/hazard buttons while GM next-round requires confirmation when actions remain", () => {
		// Player view for acting PC ("prey-1")
		const playerView = render(
			<Coc7eTurnTrackerControls
				view={null}
				isGm={false}
				characters={characters}
				ownCharacterIds={["prey-1"]}
				ruleState={{ chase: activeChase }}
			/>,
		);
		expect(playerView.queryByRole("button", { name: "进入下一轮" })).toBeNull();
		fireEvent.click(playerView.getByRole("button", { name: /^前进/ }));
		fireEvent.click(playerView.getByRole("button", { name: /谨慎前进/ }));
		fireEvent.click(playerView.getByRole("button", { name: /通过障碍检定/ }));

		expect(sent.map(([, p]) => (p as { action: string }).action)).toEqual([
			"chase-move",
			"chase-cautious",
			"chase-hazard-check",
		]);
		cleanup();
		sent.length = 0;

		// GM view: clicking next round with unspent actions opens confirmation dialog before sending force: true
		const gmView = render(
			<Coc7eTurnTrackerControls
				view={null}
				isGm
				characters={characters}
				ownCharacterIds={[]}
				ruleState={{ chase: activeChase }}
			/>,
		);
		fireEvent.click(gmView.getByRole("button", { name: "进入下一轮" }));
		expect(sent).toHaveLength(0);

		const dialog = within(document.body).getByRole("alertdialog");
		fireEvent.click(
			within(dialog).getByRole("button", { name: "确认进入下一轮" }),
		);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual([
			"rule:action",
			{ action: "chase-next-round", input: { force: true } },
		]);
	});
});
