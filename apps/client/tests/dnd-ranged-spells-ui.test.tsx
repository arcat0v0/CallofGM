import { afterEach, describe, expect, mock, test } from "bun:test";
import { dnd5e, dnd5r, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

const sent: [string, unknown][] = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push([type, payload]);
		return "command";
	},
}));

const { DndActivityPanel: Dnd5rActivityPanel } = await import(
	"../src/rules/dnd5r/activity-panel"
);
const { DndActivityEvent: Dnd5rActivityEvent } = await import(
	"../src/rules/dnd5r/activity-event"
);
const { DndCheckCard: Dnd5rCheckCard } = await import(
	"../src/rules/dnd5r/check-card"
);
const { DndActivityPanel: Dnd5eActivityPanel } = await import(
	"../src/rules/dnd5e/activity-panel"
);
const { DndActivityEvent: Dnd5eActivityEvent } = await import(
	"../src/rules/dnd5e/activity-event"
);
const { DndCheckCard: Dnd5eCheckCard } = await import(
	"../src/rules/dnd5e/check-card"
);

function setInputValue(element: HTMLInputElement, value: string) {
	fireEvent.input(element, { target: { value } });
}

afterEach(() => {
	cleanup();
	sent.length = 0;
});

describe("D&D ranged weapon and spell UI", () => {
	test("dnd5r DndActivityPanel validates range, ammo, roll mode, and submits structured activity-use", () => {
		const rows: dnd5r.CatalogRow[] = [
			{
				packId: dnd5r.SRD_PACK_ID,
				entryId: "phbamoArrows0000",
				name: "箭矢",
				originalName: "Arrows",
				type: "consumable",
				data: {},
			},
			{
				packId: dnd5r.SRD_PACK_ID,
				entryId: "phbwepLongbow000",
				name: "Longbow",
				originalName: "Longbow",
				type: "weapon",
				data: {
					category: "martial",
					attackType: "ranged",
					properties: ["amm", "hvy", "two"],
					range: { type: "distance", value: 150, long: 600, unit: "foot" },
					activities: [
						{
							id: "shoot",
							type: "attack",
							attack: { type: "ranged", source: "weapon" },
							range: { type: "distance", value: 150, long: 600, unit: "foot" },
							consumption: [
								{
									type: "ammo",
									item: { entryId: "phbamoArrows0000" },
									amount: 1,
								},
							],
							damage: [{ formula: "1d8", type: "piercing" }],
						},
					],
				},
			},
		];
		const catalog = dnd5r.createCatalog(rows);
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			weaponIds: ["longbow"],
			inventory: [{ name: "Arrows", quantity: 1 }],
		});
		const archer = {
			characterId: "archer",
			name: "Archer",
			state: {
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
			},
		} as unknown as SnapshotCharacter;
		const goblinA = { characterId: "goblin-a", name: "Goblin A" } as SnapshotCharacter;
		const goblinB = { characterId: "goblin-b", name: "Goblin B" } as SnapshotCharacter;

		render(
			<Dnd5rActivityPanel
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

		fireEvent.click(within(document.body).getByRole("button", { name: /Longbow/i }));
		const dialog = within(document.body).getByRole("dialog");
		const useButton = within(dialog).getByRole("button", { name: "使用活动" });

		// Shows range hint & ammo remaining
		expect(within(dialog).getByText(/150 \/ 600/)).toBeTruthy();
		expect(within(dialog).getByText(/箭矢.*1/)).toBeTruthy();

		// Out of range disables submit
		const distanceInput = within(dialog).getByLabelText("距离（尺）") as HTMLInputElement;
		setInputValue(distanceInput, "650");
		expect((useButton as HTMLButtonElement).disabled).toBe(true);

		// Valid long-range distance enables submit
		setInputValue(distanceInput, "200");
		expect((useButton as HTMLButtonElement).disabled).toBe(false);

		// Selecting 2 targets with only 1 arrow disables submit
		fireEvent.click(within(dialog).getByLabelText("Goblin A"));
		fireEvent.click(within(dialog).getByLabelText("Goblin B"));
		expect((useButton as HTMLButtonElement).disabled).toBe(true);

		// Uncheck second target, pick Advantage, and submit
		fireEvent.click(within(dialog).getByLabelText("Goblin B"));
		fireEvent.click(within(dialog).getByText("优势"));
		fireEvent.click(useButton);

		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual([
			"rule:action",
			{
				action: "activity-use",
				characterId: "archer",
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbwepLongbow000" },
					activityId: "shoot",
					targetIds: ["goblin-a"],
					slotLevel: undefined,
					slotPool: undefined,
					templateId: undefined,
					mode: "advantage",
					distanceFeet: 200,
					overrideCosts: undefined,
					replaceConcentration: undefined,
				},
			},
		]);
	});

	test("dnd5e DndActivityPanel submits spell attack with distance and mode", () => {
		const rows: dnd5e.CatalogRow[] = [
			{
				packId: dnd5e.SRD_PACK_ID,
				entryId: dnd5e.legacyCatalogIds.spellIds["fire-bolt"],
				name: "Fire Bolt",
				type: "spell",
				data: {
					level: 0,
					school: "evocation",
					range: { type: "distance", value: 120, unit: "foot" },
					activities: [
						{
							id: "bolt",
							type: "attack",
							attack: { type: "ranged", source: "spell" },
							range: { type: "distance", value: 120, unit: "foot" },
							damage: [{ formula: "1d10", type: "fire" }],
						},
					],
				},
			},
		];
		const catalog = dnd5e.createCatalog(rows);
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			spellIds: ["fire-bolt"],
		});
		const caster = { characterId: "wizard", name: "Wizard", state: null } as SnapshotCharacter;
		const orc = { characterId: "orc", name: "Orc" } as SnapshotCharacter;

		render(
			<Dnd5eActivityPanel
				sheet={sheet}
				catalog={catalog}
				context={{ target: caster, characters: [orc], canPerform: true, isGm: true }}
			/>,
		);

		fireEvent.click(within(document.body).getByRole("button", { name: /Fire Bolt/i }));
		const dialog = within(document.body).getByRole("dialog");
		setInputValue(
			within(dialog).getByLabelText("距离（尺）") as HTMLInputElement,
			"90",
		);
		fireEvent.click(within(dialog).getByLabelText("Orc"));
		fireEvent.click(within(dialog).getByText("劣势"));
		fireEvent.click(within(dialog).getByRole("button", { name: "使用活动" }));

		expect(sent).toHaveLength(1);
		expect(sent[0]?.[0]).toBe("rule:action");
		const payload = sent[0]?.[1] as { input: Record<string, unknown> };
		expect(payload.input.distanceFeet).toBe(90);
		expect(payload.input.mode).toBe("disadvantage");
		expect(payload.input.targetIds).toEqual(["orc"]);
	});

	test("DndActivityEvent and DndCheckCard render range band, cover, slot, ammo, and heal badges for both dnd5r and dnd5e", () => {
		const rCard = render(
			<Dnd5rActivityEvent
				event={{
					kind: "activity-used",
					payload: {
						actor: "Archer",
						entry: "Longbow",
						activity: "shoot",
						type: "attack",
						slotLevel: 2,
						distanceFeet: 200,
						rangeBand: "long",
						cover: "half",
						ammoSpent: { name: "箭矢", amount: 1, remaining: 19 },
						attacks: [
							{
								characterId: "goblin",
								name: "Goblin",
								rolls: [14, 9],
								total: 15,
								hit: true,
								critical: false,
								mode: "disadvantage",
								cover: "half",
								rangeBand: "long",
							},
						],
						rolls: [{ type: "piercing", dice: [6], total: 9 }],
						requests: [],
						resolved: [{ characterId: "ally", name: "Ally", heal: 12 }],
					},
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => undefined}
			/>,
		);
		expect(rCard.getByText("2 环法术位")).toBeTruthy();
		expect(rCard.getByText("200 ft")).toBeTruthy();
		expect(rCard.getAllByText("远距劣势").length).toBeGreaterThan(0);
		expect(rCard.getAllByText("半掩护").length).toBeGreaterThan(0);
		expect(rCard.getByText("消耗 箭矢 ×1（余 19）")).toBeTruthy();
		expect(rCard.getByText("治疗 +12")).toBeTruthy();

		const eCard = render(
			<Dnd5eActivityEvent
				event={{
					kind: "activity-used",
					payload: {
						actor: "Wizard",
						entry: "Magic Missile",
						activity: "dart",
						type: "damage",
						slotLevel: 1,
						distanceFeet: 60,
						attacks: [],
						rolls: [{ type: "force", dice: [4], total: 5 }],
						requests: [],
						resolved: [
							{ characterId: "mage", name: "Mage", damage: 0, reaction: "护盾术" },
						],
					},
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => undefined}
			/>,
		);
		expect(eCard.getByText("1 环法术位")).toBeTruthy();
		expect(eCard.getByText("60 ft")).toBeTruthy();
		expect(eCard.getByText("护盾术")).toBeTruthy();

		const check5r = render(
			<Dnd5rCheckCard
				speakerName="Archer"
				time="12:00"
				eventId={12}
				check={{
					skill: "Longbow",
					roll: 12,
					target: 0,
					difficulty: "劣势",
					outcome: "success",
					label: "命中",
					d20: {
						ruleId: "dnd5r",
						kind: "attack",
						mode: "disadvantage",
						rolls: [18, 12],
						roll: 12,
						modifier: 6,
						total: 18,
						dc: null,
						outcome: "hit",
						success: true,
						distanceFeet: 200,
						rangeBand: "long",
						cover: "half",
					} as never,
				}}
			/>,
		);
		expect(within(check5r.container).getByText("200 ft")).toBeTruthy();

		const check5e = render(
			<Dnd5eCheckCard
				speakerName="Ranger"
				time="12:01"
				eventId={13}
				check={{
					skill: "Longbow",
					roll: 10,
					target: 0,
					difficulty: "劣势",
					outcome: "failure",
					label: "未命中",
					d20: {
						ruleId: "dnd5e",
						kind: "attack",
						mode: "disadvantage",
						rolls: [16, 10],
						roll: 10,
						modifier: 5,
						total: 15,
						dc: null,
						outcome: "miss",
						success: false,
						distanceFeet: 5,
						rangeBand: "close",
						cover: "three-quarters",
					} as never,
				}}
			/>,
		);
		expect(within(check5e.container).getByText("贴身远程劣势")).toBeTruthy();
		expect(within(check5e.container).getByText("3/4 掩护")).toBeTruthy();
	});
});
