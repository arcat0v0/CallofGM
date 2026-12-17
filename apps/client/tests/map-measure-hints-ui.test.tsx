import { afterEach, describe, expect, mock, test } from "bun:test";
import { dnd5e, dnd5r, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render, within } from "@testing-library/react";

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: () => "command",
}));

const currentCatalog = await import("../src/rules/dnd5r/content-catalog");
const legacyCatalog = await import("../src/rules/dnd5e/content-catalog");
const mock5rCatalog = dnd5r.createCatalog([]);
mock.module("../src/rules/dnd5r/content-catalog", () => ({
	...currentCatalog,
	useDndCatalog: () => ({ catalog: mock5rCatalog, loading: false, error: null }),
}));
mock.module("../src/rules/dnd5e/content-catalog", () => ({
	...legacyCatalog,
	useDndCatalog: () => ({ catalog: dnd5e.emptyCatalog, loading: false, error: null }),
}));

const { DndCheckControls: Dnd5rCheckControls } = await import(
	"../src/rules/dnd5r/check-controls"
);
const { DndCheckControls: Dnd5eCheckControls } = await import(
	"../src/rules/dnd5e/check-controls"
);
const { DndActivityPanel: Dnd5rActivityPanel } = await import(
	"../src/rules/dnd5r/activity-panel"
);
const { DndActivityPanel: Dnd5eActivityPanel } = await import(
	"../src/rules/dnd5e/activity-panel"
);
const { DndActivityEvent: Dnd5rActivityEvent } = await import(
	"../src/rules/dnd5r/activity-event"
);
const { DndActivityEvent: Dnd5eActivityEvent } = await import(
	"../src/rules/dnd5e/activity-event"
);
const { Coc7eAttackLauncher } = await import(
	"../src/rules/coc7e/attack-launcher"
);

afterEach(() => {
	cleanup();
});

describe("Map measurement hints and multi-projectile Shield receipt compatibility", () => {
	test("dnd5r & dnd5e check-controls show map distance and wall cover lower-bound notes", () => {
		const sheet5r = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			weaponIds: ["longbow"],
		});
		const char5r = {
			characterId: "archer-5r",
			name: "Archer 5r",
			kind: "pc",
			sheet: sheet5r,
			state: null,
		} as unknown as SnapshotCharacter;

		const rView = render(
			<Dnd5rCheckControls character={char5r} gm={false} disabled={false} ruleState={null} />,
		);
		fireEvent.click(within(rView.container).getByRole("combobox", { name: "检定类型" }));
		fireEvent.click(within(document.body).getByRole("option", { name: "攻击" }));
		expect(within(rView.container).getByText(/实测距离为准/)).toBeTruthy();
		expect(within(rView.container).getByText(/墙体取掩护下限/)).toBeTruthy();
		cleanup();

		const sheet5e = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			weaponIds: ["longbow"],
		});
		const char5e = {
			characterId: "archer-5e",
			name: "Archer 5e",
			kind: "pc",
			sheet: sheet5e,
			state: null,
		} as unknown as SnapshotCharacter;

		const eView = render(
			<Dnd5eCheckControls character={char5e} gm={false} disabled={false} ruleState={null} />,
		);
		fireEvent.click(within(eView.container).getByRole("combobox", { name: "检定类型" }));
		fireEvent.click(within(document.body).getByRole("option", { name: "攻击" }));
		expect(within(eView.container).getByText(/实测距离为准/)).toBeTruthy();
		expect(within(eView.container).getByText(/墙体取掩护下限/)).toBeTruthy();
	});

	test("dnd5r & dnd5e activity-panel show map distance and wall cover notes next to inputs", () => {
		const rows5r: dnd5r.CatalogRow[] = [
			{
				packId: dnd5r.SRD_PACK_ID,
				entryId: "phbsplFireBolt00",
				name: "Fire Bolt",
				originalName: "Fire Bolt",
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
		const sheet5r = dnd5r.CharacterSheet.parse({
			...dnd5r.createBlankSheet(),
			spellIds: ["dnd5r-srd/phbsplFireBolt00"],
		});
		const caster5r = { characterId: "w5r", name: "Wizard", state: null } as SnapshotCharacter;
		render(
			<Dnd5rActivityPanel
				sheet={sheet5r}
				catalog={dnd5r.createCatalog(rows5r)}
				context={{ target: caster5r, characters: [], canPerform: true, isGm: false }}
			/>,
		);
		fireEvent.click(within(document.body).getByRole("button", { name: /Fire Bolt/i }));
		const dialog5r = within(document.body).getByRole("dialog");
		expect(within(dialog5r).getByText(/实测距离为准/)).toBeTruthy();
		expect(within(dialog5r).getByText(/墙体取掩护下限/)).toBeTruthy();
		cleanup();

		const rows5e: dnd5e.CatalogRow[] = [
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
		const sheet5e = dnd5e.CharacterSheet.parse({
			...dnd5e.createBlankSheet(),
			spellIds: ["fire-bolt"],
		});
		const caster5e = { characterId: "w5e", name: "Wizard", state: null } as SnapshotCharacter;
		render(
			<Dnd5eActivityPanel
				sheet={sheet5e}
				catalog={dnd5e.createCatalog(rows5e)}
				context={{ target: caster5e, characters: [], canPerform: true, isGm: false }}
			/>,
		);
		fireEvent.click(within(document.body).getByRole("button", { name: /Fire Bolt/i }));
		const dialog5e = within(document.body).getByRole("dialog");
		expect(within(dialog5e).getByText(/实测距离为准/)).toBeTruthy();
		expect(within(dialog5e).getByText(/墙体取掩护下限/)).toBeTruthy();
	});

	test("CoC 7e attack-launcher shows map distance priority note without promising wall occlusion", () => {
		const sheet = {
			attributes: { str: 50, con: 50, siz: 50, dex: 50, app: 50, int: 50, pow: 50, edu: 50, luck: 50 },
			skills: [{ name: "射击(手枪)", value: 60 }],
			weapons: [
				{
					name: ".38 左轮手枪",
					skillKey: "射击(手枪)",
					damage: "1d10",
					range: "15米",
					attacksPerRound: "1(3)",
					ammo: 6,
					malfunction: 100,
				},
			],
		};
		const investigator = {
			characterId: "pc-1",
			name: "调查员",
			kind: "pc",
			sheet,
			state: null,
		} as unknown as SnapshotCharacter;
		const cultist = {
			characterId: "npc-1",
			name: "教徒",
			kind: "npc",
			sheet: { attributes: { str: 50, dex: 50 }, skills: [], weapons: [] },
			state: null,
		} as unknown as SnapshotCharacter;

		const view = render(
			<Coc7eAttackLauncher
				characters={[investigator, cultist]}
				attacker={investigator}
				isGm={false}
				disabled={false}
			/>,
		);
		fireEvent.click(within(view.container).getByRole("button", { name: /远程/ }));
		expect(within(view.container).getByText(/优先取实测距离.*不自动判定墙体遮挡/)).toBeTruthy();
	});

	test("multi-projectile Scorching Ray initial & Shield resolution receipts stay compatible in both dnd5r and dnd5e", () => {
		const initialPayload: dnd5r.ActivityCard = {
			actor: "Wizard",
			targets: [{ id: "mage", name: "Mage" }],
			entry: "Scorching Ray",
			activity: "Cast",
			type: "attack",
			automated: true,
			stage: "initial",
			distanceFeet: 20,
			attacks: [
				{ characterId: "mage", name: "Mage", projectileIndex: 1, rolls: [10], total: 16, hit: true, critical: false, cover: "half" },
				{ characterId: "mage", name: "Mage", projectileIndex: 2, rolls: [15], total: 21, hit: true, critical: false, cover: "half" },
			],
			rolls: [
				{ type: "fire", dice: [4, 5], total: 9, critical: false },
				{ type: "fire", dice: [5, 5], total: 10, critical: false },
			],
			projectiles: {
				kind: "ray",
				maxCount: 3,
				allocated: 2,
				items: [
					{
						index: 1,
						characterId: "mage",
						name: "Mage",
						attack: { rolls: [10], total: 16, hit: true, critical: false, cover: "half" },
						rolls: [{ type: "fire", dice: [4, 5], total: 9, critical: false }],
						totalDamage: 9,
					},
					{
						index: 2,
						characterId: "mage",
						name: "Mage",
						attack: { rolls: [15], total: 21, hit: true, critical: false, cover: "half" },
						rolls: [{ type: "fire", dice: [5, 5], total: 10, critical: false }],
						totalDamage: 10,
					},
				],
			},
			resolved: [
				{ characterId: "mage", name: "Mage", projectiles: 2, hits: 2, pending: true, windowId: "win-1" },
			],
			requests: [],
		};

		const initial5r = render(
			<Dnd5rActivityEvent
				event={{ kind: "activity-used", characterId: "wizard", payload: initialPayload }}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(within(initial5r.container).getByText("20 ft")).toBeTruthy();
		expect(within(initial5r.container).getAllByText("反应前命中")).toHaveLength(2);
		expect(within(initial5r.container).getAllByText("半掩护").length).toBeGreaterThanOrEqual(2);
		cleanup();

		const resolutionPayload: dnd5e.ActivityCard = {
			...initialPayload,
			stage: "resolution",
			reactionWindowId: "win-1",
			attacks: [
				{ characterId: "mage", name: "Mage", projectileIndex: 1, rolls: [10], total: 16, hit: false, critical: false, cover: "half" },
				{ characterId: "mage", name: "Mage", projectileIndex: 2, rolls: [15], total: 21, hit: true, critical: false, cover: "half" },
			],
			projectiles: {
				...initialPayload.projectiles!,
				items: [
					{
						...initialPayload.projectiles!.items[0]!,
						attack: { rolls: [10], total: 16, hit: false, critical: false, cover: "half" },
					},
					initialPayload.projectiles!.items[1]!,
				],
			},
			resolved: [
				{ characterId: "mage", name: "Mage", projectiles: 2, hits: 1, damage: 10, reaction: "护盾术", cover: "half" },
			],
		};

		const resolved5e = render(
			<Dnd5eActivityEvent
				event={{ kind: "activity-used", characterId: "wizard", payload: resolutionPayload }}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(within(resolved5e.container).getByText("反应结算")).toBeTruthy();
		expect(within(resolved5e.container).getByText("未命中")).toBeTruthy();
		expect(within(resolved5e.container).getByText("命中")).toBeTruthy();
		expect(within(resolved5e.container).getByText("命中 1/2 发")).toBeTruthy();
		expect(within(resolved5e.container).getByText("护盾术")).toBeTruthy();
	});
});
