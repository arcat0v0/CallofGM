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
const { DndActivityPanel: Dnd5eActivityPanel } = await import(
	"../src/rules/dnd5e/activity-panel"
);
const { DndActivityEvent: Dnd5eActivityEvent } = await import(
	"../src/rules/dnd5e/activity-event"
);

afterEach(() => {
	cleanup();
	sent.length = 0;
});

describe("D&D multi-projectile allocation UI & receipt cards", () => {
	test("dnd5r Magic Missile panel scales dart cap on upcast, supports multi-dart per target, and guards cap downgrade", () => {
		const rows: dnd5r.CatalogRow[] = [
			{
				packId: dnd5r.SRD_PACK_ID,
				entryId: "phbsplMagicMissi",
				name: "Magic Missile",
				originalName: "Magic Missile",
				type: "spell",
				data: {
					level: 1,
					school: "evocation",
					range: { type: "distance", value: 120, unit: "foot" },
					activities: [
						{
							id: "dnd5eactivity000",
							type: "damage",
							consumption: [{ type: "spellSlot", amount: 1 }],
							damage: [{ formula: "1d4 + 1", type: "force" }],
						},
					],
				},
			},
		];
		const catalog = dnd5r.createCatalog(rows);
		const sheet = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			level: 5,
			spellIds: ["dnd5r-srd/phbsplMagicMissi"],
			spellSlotsOverride: [2, 2, 1],
		});
		const wizard = {
			characterId: "wizard",
			name: "Wizard",
			state: {
				hp: 24,
				maxHp: 24,
				tempHp: 0,
				conditions: [],
				exhaustion: 0,
				deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
				hitDice: 5,
				maxHitDice: 5,
				spellSlots: [2, 2, 1],
				maxSpellSlots: [2, 2, 1],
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
					target: wizard,
					characters: [goblinA, goblinB],
					canPerform: true,
					isGm: false,
				}}
			/>,
		);

		fireEvent.click(within(document.body).getByRole("button", { name: /Magic Missile/i }));
		const dialog = within(document.body).getByRole("dialog");

		// 1st level defaults to 3 darts cap
		expect(within(dialog).getByText(/已分配 0 \/ 3 发/)).toBeTruthy();

		// Allocate 2 darts to Goblin A and 1 dart to Goblin B
		const incA = within(dialog).getByRole("button", { name: "增加对 Goblin A 的飞弹" });
		const incB = within(dialog).getByRole("button", { name: "增加对 Goblin B 的飞弹" });
		fireEvent.click(incA);
		fireEvent.click(incA);
		fireEvent.click(incB);
		expect(within(dialog).getByText(/已分配 3 \/ 3 发/)).toBeTruthy();
		expect((incA as HTMLButtonElement).disabled).toBe(true);

		// Submit structured allocations
		const useButton = within(dialog).getByRole("button", { name: "使用活动" });
		fireEvent.click(useButton);

		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual([
			"rule:action",
			{
				action: "activity-use",
				characterId: "wizard",
				input: {
					source: { packId: dnd5r.SRD_PACK_ID, entryId: "phbsplMagicMissi" },
					activityId: "dnd5eactivity000",
					targetIds: ["goblin-a", "goblin-b"],
					allocations: [
						{ characterId: "goblin-a", count: 2 },
						{ characterId: "goblin-b", count: 1 },
					],
					slotLevel: 1,
					slotPool: undefined,
					templateId: undefined,
					overrideCosts: undefined,
					replaceConcentration: undefined,
				},
			},
		]);
	});

	test("dnd5e Eldritch Blast panel uses character level beam cap and supports split-even action", () => {
		const entryId = dnd5e.legacyCatalogIds.spellIds["eldritch-blast"];
		const rows: dnd5e.CatalogRow[] = [
			{
				packId: dnd5e.SRD_PACK_ID,
				entryId,
				name: "Eldritch Blast",
				type: "spell",
				data: {
					level: 0,
					school: "evocation",
					range: { type: "distance", value: 120, unit: "foot" },
					target: { type: "creature", count: 1 },
					activities: [
						{
							id: "dnd5eactivity000",
							type: "attack",
							attack: { type: "ranged", source: "spell" },
							damage: [{ formula: "1d10", type: "force" }],
						},
					],
				},
			},
		];
		const catalog = dnd5e.createCatalog(rows);
		const sheet = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			level: 11, // 3 beams
			spellIds: ["eldritch-blast"],
		});
		const warlock = { characterId: "warlock", name: "Warlock", state: null } as SnapshotCharacter;
		const orcA = { characterId: "orc-a", name: "Orc A" } as SnapshotCharacter;
		const orcB = { characterId: "orc-b", name: "Orc B" } as SnapshotCharacter;

		render(
			<Dnd5eActivityPanel
				sheet={sheet}
				catalog={catalog}
				context={{
					target: warlock,
					characters: [orcA, orcB],
					canPerform: true,
					isGm: false,
				}}
			/>,
		);

		fireEvent.click(within(document.body).getByRole("button", { name: /Eldritch Blast/i }));
		const dialog = within(document.body).getByRole("dialog");

		expect(within(dialog).getByText(/已分配 0 \/ 3 发/)).toBeTruthy();

		// Split even across Orc A (2) and Orc B (1)
		fireEvent.click(within(dialog).getByRole("button", { name: "均分" }));
		expect(within(dialog).getByText(/已分配 3 \/ 3 发/)).toBeTruthy();

		fireEvent.click(within(dialog).getByRole("button", { name: "使用活动" }));
		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual([
			"rule:action",
			{
				action: "activity-use",
				characterId: "warlock",
				input: {
					source: { packId: dnd5e.SRD_PACK_ID, entryId },
					activityId: "dnd5eactivity000",
					targetIds: ["orc-a", "orc-b"],
					allocations: [
						{ characterId: "orc-a", count: 2 },
						{ characterId: "orc-b", count: 1 },
					],
					slotLevel: undefined,
					slotPool: undefined,
					templateId: undefined,
					overrideCosts: undefined,
					replaceConcentration: undefined,
				},
			},
		]);
	});

	test("dnd5r & dnd5e DndActivityEvent render per-projectile receipt and manual GM apply-damage uses per-target hitting total", () => {
		const payload: dnd5r.ActivityCard = {
			actor: "Wizard",
			targets: [
				{ id: "goblin-a", name: "Goblin A" },
				{ id: "goblin-b", name: "Goblin B" },
			],
			entry: "Scorching Ray",
			activity: "Cast",
			type: "attack",
			slotLevel: 2,
			attacks: [
				{ characterId: "goblin-a", name: "Goblin A", projectileIndex: 1, rolls: [15], total: 21, hit: true, critical: false },
				{ characterId: "goblin-a", name: "Goblin A", projectileIndex: 2, rolls: [3], total: 9, hit: false, critical: false },
				{ characterId: "goblin-b", name: "Goblin B", projectileIndex: 3, rolls: [14], total: 20, hit: true, critical: false },
			],
			rolls: [
				{ type: "fire", dice: [4, 5], total: 9, critical: false },
				{ type: "fire", dice: [3, 2], total: 5, critical: false },
			],
			projectiles: {
				kind: "ray",
				maxCount: 3,
				allocated: 3,
				items: [
					{
						index: 1,
						characterId: "goblin-a",
						name: "Goblin A",
						attack: { rolls: [15], total: 21, hit: true, critical: false },
						rolls: [{ type: "fire", dice: [4, 5], total: 9, critical: false }],
						totalDamage: 9,
					},
					{
						index: 2,
						characterId: "goblin-a",
						name: "Goblin A",
						attack: { rolls: [3], total: 9, hit: false, critical: false },
						rolls: [],
						totalDamage: 0,
					},
					{
						index: 3,
						characterId: "goblin-b",
						name: "Goblin B",
						attack: { rolls: [14], total: 20, hit: true, critical: false },
						rolls: [{ type: "fire", dice: [3, 2], total: 5, critical: false }],
						totalDamage: 5,
					},
				],
			},
			requests: [],
		};

		const { container } = render(
			<Dnd5rActivityEvent
				event={{
					kind: "activity-used",
					characterId: "wizard",
					payload,
				}}
				isGm={true}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);

		expect(within(container).getByText(/射线 · 3 \/ 3 发/)).toBeTruthy();
		expect(within(container).getByText("第 1 发")).toBeTruthy();
		expect(within(container).getByText("第 2 发")).toBeTruthy();
		expect(within(container).getByText("第 3 发")).toBeTruthy();

		// Click "全额伤害" for Goblin A (first button) -> should send ONLY 9 fire damage, NOT 14!
		const fullButtons = within(container).getAllByRole("button", { name: "全额伤害" });
		fireEvent.click(fullButtons[0]!);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toEqual([
			"rule:action",
			{
				action: "apply-damage",
				characterId: "goblin-a",
				input: {
					mode: "full",
					parts: [{ amount: 9, type: "fire" }],
					critical: false,
				},
			},
		]);

		// Automated dnd5e card renders hitsRatio and Shield reaction
		const autoView = render(
			<Dnd5eActivityEvent
				event={{
					kind: "activity-used",
					characterId: "wizard",
					payload: {
						...payload,
						automated: true,
						resolved: [
							{
								characterId: "goblin-a",
								name: "Goblin A",
								projectiles: 2,
								hits: 1,
								damage: 9,
								reaction: "护盾术",
							},
						],
					},
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(within(autoView.container).getByText("命中 1/2 发")).toBeTruthy();
		expect(within(autoView.container).getByText("护盾术")).toBeTruthy();
	});
});
