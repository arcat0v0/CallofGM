import { afterEach, describe, expect, mock, test } from "bun:test";
import { dnd5e, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

const sent: [string, unknown][] = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push([type, payload]);
		return "command";
	},
}));

const { DndActivityPanel } = await import(
	"../src/rules/dnd5e/activity-panel"
);

afterEach(() => {
	cleanup();
	sent.length = 0;
});

function makeReal2014Rows(): dnd5e.CatalogRow[] {
	return [
		{
			packId: dnd5e.SRD_PACK_ID,
			entryId: "3c7JXOzsv55gqJS5",
			name: "Arrow",
			type: "consumable",
			data: { category: "ammo", destroyOnDepletion: false },
		},
		{
			packId: dnd5e.SRD_PACK_ID,
			entryId: "SItCnYBqhzqBoaWG",
			name: "Crossbow Bolt",
			type: "consumable",
			data: { category: "ammo", destroyOnDepletion: false },
		},
		{
			packId: dnd5e.SRD_PACK_ID,
			entryId: "3cymOVja8jXbzrdT",
			name: "Longbow",
			type: "weapon",
			data: {
				category: "martial",
				attackType: "ranged",
				properties: ["amm", "hvy", "two"],
				range: { type: "distance", value: 150, long: 600, unit: "foot" },
				activities: [
					{
						id: "dnd5eactivity000",
						activation: { type: "action", cost: 1 },
						consumption: [
							{
								type: "ammo",
								item: { entryId: "phbamoArrows0000" },
								amount: 1,
							},
						],
						range: { type: "distance", value: 150, long: 600, unit: "foot" },
						effectIds: [],
						type: "attack",
						attack: { type: "ranged", source: "weapon" },
						damage: [{ formula: "1d8", type: "piercing" }],
					},
				],
			},
		},
		{
			packId: dnd5e.SRD_PACK_ID,
			entryId: "3gynWO9sN4OLGMWD",
			name: "Sling",
			type: "weapon",
			data: {
				category: "simple",
				attackType: "ranged",
				properties: ["amm"],
				range: { type: "distance", value: 30, long: 120, unit: "foot" },
				activities: [
					{
						id: "dnd5eactivity000",
						activation: { type: "action", cost: 1 },
						consumption: [
							{
								type: "ammo",
								item: { entryId: "phbamoBulletsSli" },
								amount: 1,
							},
						],
						range: { type: "distance", value: 30, long: 120, unit: "foot" },
						effectIds: [],
						type: "attack",
						attack: { type: "ranged", source: "weapon" },
						damage: [{ formula: "1d4", type: "bludgeoning" }],
					},
				],
			},
		},
		{
			packId: dnd5e.SRD_PACK_ID,
			entryId: "wNWK6yJMHG9ANqQV",
			name: "Blowgun",
			type: "weapon",
			data: {
				category: "martial",
				attackType: "ranged",
				properties: ["amm", "lod"],
				range: { type: "distance", value: 25, long: 100, unit: "foot" },
				activities: [
					{
						id: "dnd5eactivity000",
						activation: { type: "action", cost: 1 },
						consumption: [
							{
								type: "ammo",
								item: { entryId: "phbamoNeedles000" },
								amount: 1,
							},
						],
						range: { type: "distance", value: 25, long: 100, unit: "foot" },
						effectIds: [],
						type: "attack",
						attack: { type: "ranged", source: "weapon" },
						damage: [{ formula: "1", type: "piercing" }],
					},
				],
			},
		},
	];
}

function makeState(ammoSpent?: Record<string, number>) {
	return {
		hp: 20,
		maxHp: 20,
		tempHp: 0,
		conditions: [],
		exhaustion: 0,
		deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
		hitDice: 1,
		maxHitDice: 1,
		spellSlots: [],
		maxSpellSlots: [],
		resources: {},
		...(ammoSpent ? { ammoSpent } : {}),
	};
}

describe("D&D 2014 (dnd5e) SRD ammo fallback UI", () => {
	test("counts mixed EN/ZH stacks with spent ammo and disables submit when insufficient", () => {
		const catalog = dnd5e.createCatalog(makeReal2014Rows());
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			weaponIds: ["longbow"],
			inventory: [
				{ name: "Arrow", quantity: 1 },
				{ name: "箭矢", quantity: 1 },
			],
		});
		const archer = {
			characterId: "archer",
			name: "Archer",
			state: makeState({ [`${dnd5e.SRD_PACK_ID}/3c7JXOzsv55gqJS5`]: 1 }),
		} as unknown as SnapshotCharacter;
		const goblinA = {
			characterId: "goblin-a",
			name: "Goblin A",
		} as SnapshotCharacter;
		const goblinB = {
			characterId: "goblin-b",
			name: "Goblin B",
		} as SnapshotCharacter;

		render(
			<DndActivityPanel
				sheet={sheet}
				catalog={catalog}
				context={{
					target: archer,
					characters: [goblinA, goblinB],
					canPerform: true,
					isGm: false,
				}}
			/>,
		);

		fireEvent.click(
			within(document.body).getByRole("button", { name: /Longbow/i }),
		);
		const dialog = within(document.body).getByRole("dialog");
		const useButton = within(dialog).getByRole("button", {
			name: "使用活动",
		}) as HTMLButtonElement;

		// 1 + 1 - 1 spent = 1 remaining -> sufficient for 1 target
		expect(within(dialog).getByText(/弹药 Arrow：剩余 1（本次消耗 1）/)).toBeTruthy();
		expect(useButton.disabled).toBe(false);

		// Selecting 2 targets requires 2 > 1 -> disables submit for non-GM
		fireEvent.click(within(dialog).getByLabelText("Goblin A"));
		fireEvent.click(within(dialog).getByLabelText("Goblin B"));
		expect(
			within(dialog).getByText(/弹药 Arrow 不足（剩余 1，需要 2）/),
		).toBeTruthy();
		expect(useButton.disabled).toBe(true);
	});

	test("resolves Sling Bullets & Blowgun Needles fallback without catalog entry and enforces disable/GM override", () => {
		const catalog = dnd5e.createCatalog(makeReal2014Rows());
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			weaponIds: ["sling", "blowgun"],
			inventory: [
				{ name: "投石索弹丸", quantity: 1 },
				{ name: "吹箭", quantity: 1 },
			],
		});
		const scout = {
			characterId: "scout",
			name: "Scout",
			state: makeState({ [`${dnd5e.SRD_PACK_ID}/phbamoNeedles000`]: 1 }),
		} as unknown as SnapshotCharacter;
		const goblin = {
			characterId: "goblin",
			name: "Goblin",
		} as SnapshotCharacter;

		render(
			<DndActivityPanel
				sheet={sheet}
				catalog={catalog}
				context={{
					target: scout,
					characters: [goblin],
					canPerform: true,
					isGm: true,
				}}
			/>,
		);

		// Sling has 1 Chinese-named bullet -> enabled and submits
		fireEvent.click(
			within(document.body).getByRole("button", { name: /Sling/i }),
		);
		let dialog = within(document.body).getByRole("dialog");
		let useButton = within(dialog).getByRole("button", {
			name: "使用活动",
		}) as HTMLButtonElement;
		expect(
			within(dialog).getByText(/弹药 Sling Bullets：剩余 1（本次消耗 1）/),
		).toBeTruthy();
		expect(useButton.disabled).toBe(false);
		fireEvent.click(useButton);
		expect(sent).toHaveLength(1);

		// Blowgun has 1 needle - 1 spent = 0 -> disabled until GM checks override
		fireEvent.click(
			within(document.body).getByRole("button", { name: /Blowgun/i }),
		);
		dialog = within(document.body).getByRole("dialog");
		useButton = within(dialog).getByRole("button", {
			name: "使用活动",
		}) as HTMLButtonElement;
		expect(
			within(dialog).getByText(/弹药 Blowgun Needles 不足（剩余 0，需要 1）/),
		).toBeTruthy();
		expect(useButton.disabled).toBe(true);

		fireEvent.click(within(dialog).getByRole("checkbox", { name: "本次免除消耗" }));
		expect(useButton.disabled).toBe(false);
	});
});
