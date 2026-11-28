import { afterEach, expect, mock, test } from "bun:test";
import { dnd5r, MapConfig, type SnapshotCharacter } from "@cogm/shared";
import {
	cleanup,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";

const sent: [string, unknown][] = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push([type, payload]);
		return "command";
	},
}));

const { DndActivityPanel } = await import("../src/rules/dnd5r/activity-panel");
const { DndActivityEvent } = await import("../src/rules/dnd5r/activity-event");
const { setActiveMapSession } = await import(
	"../src/features/map/active-session"
);
const { TemplateSettings } = await import(
	"../src/features/map/measure/template-settings"
);
const sheet = dnd5r.CharacterSheet.parse({
	...dnd5r.createBlankSheet(),
	spellIds: ["dnd5r-srd/fixture"],
});
const caster = {
	characterId: "caster",
	name: "Caster",
	state: null,
} as SnapshotCharacter;
const rows = [
	{
		packId: "dnd5r-srd",
		entryId: "fixture",
		type: "spell",
		name: "Frost Burst",
		data: {
			level: 0,
			school: "evocation",
			activities: [
				{
					id: "burst",
					type: "save",
					save: { abilities: ["dex"] },
					target: { template: { shape: "sphere", size: 10, unit: "foot" } },
					damage: [{ type: "cold", formula: "1d6" }],
				},
			],
		},
	},
];
afterEach(() => {
	cleanup();
	setActiveMapSession(null);
	sent.length = 0;
});

test("the bottom sheet places and selects through the P2 template tool before sending the activity", async () => {
	const docs: unknown[] = [];
	let selected: readonly string[] = [];
	setActiveMapSession({
		engine: {
			config: MapConfig.parse({
				grid: { type: "square", size: 100, distance: 5, units: "ft" },
			}),
			getView: () => ({ center: { x: 4000, y: 3000 } }),
			getTargets: () => ["near"],
			setTargets: (ids: readonly string[]) => {
				selected = ids;
			},
			events: { on: () => () => undefined },
		},
		measure: {
			getPolicy: () => dnd5r.dnd5rMeasurementPolicy,
			templates: new TemplateSettings(),
		},
		store: {
			getDoc: () => ({ id: "near", x: 0, y: 0, width: 1, height: 1, characterId: "caster" }),
			getDocs: () => [
				{ id: "near", x: 0, y: 0, width: 1, height: 1, characterId: "caster" },
				{ id: "far", x: 900, y: 900, width: 1, height: 1 },
			],
			create: async (_collection: string, records: unknown[]) => {
				docs.push(...records);
				return ["template"];
			},
			permissions: { canCreate: () => true },
		},
	} as unknown as NonNullable<Parameters<typeof setActiveMapSession>[0]>);
	const view = render(
		<DndActivityPanel
			sheet={sheet}
			catalog={dnd5r.createCatalog(rows)}
			context={{
				target: caster,
				characters: [caster],
				canPerform: true,
			}}
		/>,
	);
	fireEvent.click(view.getByRole("button", { name: /Frost Burst/ }));
	const dialog = view.getByRole("dialog");
	expect(dialog.getAttribute("data-side")).toBe("bottom");
	fireEvent.click(
		within(dialog).getByRole("button", { name: "放置模板并使用" }),
	);
	await waitFor(() =>
		expect(sent).toMatchObject([
			[
				"rule:action",
				{
					action: "activity-use",
					characterId: "caster",
					input: { templateId: "template", activityId: "burst", targetIds: [] },
				},
			],
		]),
	);
	expect(selected).toEqual(["near"]);
	expect(docs).toMatchObject([{ shape: "circle", distance: 10, x: 50, y: 50 }]);
});

test("one activity card collects each target's result and rolls only a pending request", () => {
	const view = render(
		<DndActivityEvent
			results={new Map([["a", "Dexterity · 19"]])}
			pendingIds={new Set(["b"])}
			respond={(requestId) => sent.push(["check:respond", { requestId }])}
			event={{
				kind: "activity-used",
				payload: {
					actor: "Caster",
					entry: "Frost Burst",
					type: "save",
					activity: "save",
					attacks: [],
					rolls: [{ type: "cold", dice: [5], total: 5 }],
					requests: [
						{
							id: "a",
							characterId: "a",
							name: "First",
							skillKey: "save:dex",
							dc: 15,
						},
						{
							id: "b",
							characterId: "b",
							name: "Second",
							skillKey: "save:dex",
							dc: 15,
						},
					],
				},
			}}
		/>,
	);
	expect(view.getByText("Dexterity · 19")).toBeTruthy();
	expect(view.getByText("等待豁免或检定")).toBeTruthy();
	fireEvent.click(view.getByRole("button", { name: "掷骰" }));
	expect(sent).toEqual([["check:respond", { requestId: "b" }]]);
});

test("damage cards let the GM apply each target's critical damage band", () => {
	const view = render(
		<DndActivityEvent
			isGm
			results={new Map()}
			pendingIds={new Set()}
			respond={() => undefined}
			event={{
				kind: "activity-used",
				payload: {
					actor: "Caster",
					entry: "Frost Burst",
					type: "attack",
					activity: "attack",
					targets: [{ id: "target", name: "Target" }],
					attacks: [{ characterId: "target", name: "Target", rolls: [20], total: 23, hit: true, critical: true }],
					rolls: [
						{ type: "cold", dice: [5], total: 5, critical: false },
						{ type: "cold", dice: [5, 3], total: 8, critical: true },
					],
					requests: [],
				},
			}}
		/>,
	);
	fireEvent.click(view.getByRole("button", { name: "半额伤害" }));
	expect(sent).toEqual([[
		"rule:action", {
			action: "apply-damage", characterId: "target",
			input: { mode: "half", parts: [{ type: "cold", amount: 8 }], critical: true },
		},
	]]);
});

test("the activity sheet explicitly confirms replacing concentration", () => {
	const source = { packId: "dnd5r-srd", entryId: "fixture" };
	const concentrator = {
		...caster,
		state: {
			hp: 10, maxHp: 10, tempHp: 0, conditions: [], exhaustion: 0,
			deathSaves: { successes: 0, failures: 0, stable: false, dead: false },
			hitDice: 1, maxHitDice: 1, spellSlots: [1], maxSpellSlots: [1], resources: {},
			concentration: { id: "prior", source, name: "Prior Ward" },
		},
	};
	const catalog = dnd5r.createCatalog([{
		...rows[0]!,
		data: {
			level: 1, school: "abjuration",
			duration: { unit: "minute", value: 1, concentration: true },
			activities: [{ id: "ward", type: "utility", target: { type: "self" },
				consumption: [{ type: "spellSlot", amount: 1 }] }],
		},
	}]);
	const view = render(<DndActivityPanel sheet={sheet} catalog={catalog}
		context={{ target: concentrator, characters: [concentrator], canPerform: true }} />);
	fireEvent.click(view.getByRole("button", { name: /Frost Burst/ }));
	const dialog = view.getByRole("dialog");
	const use = within(dialog).getByRole("button", { name: "使用活动" }) as HTMLButtonElement;
	expect(use.disabled).toBe(true);
	fireEvent.click(within(dialog).getByRole("checkbox", { name: /结束「Prior Ward」/ }));
	expect(use.disabled).toBe(false);
	fireEvent.click(use);
	expect(sent).toMatchObject([["rule:action", {
		action: "activity-use", input: { activityId: "ward", replaceConcentration: true },
	}]]);
});
