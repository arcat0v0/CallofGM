/** Run with Bun. Each trial starts with fresh actors and no prior casts, scene or encounter. */
import { fileURLToPath } from "node:url";
import { ContentEntry, dnd5e, dnd5r, type RuleActionCommand } from "@cogm/shared";
import { readBundledContentPack } from "@/modules/content-packs";
import { Dnd5eRuleSystem } from "@/rules/dnd5e";
import { Dnd5rRuleSystem } from "@/rules/dnd5r";
import type { RuleSystem } from "@/rules/rule-system";

async function attempt<Sheet, State>(
	rule: RuleSystem<Sheet, State>,
	sheet: Sheet,
	command: RuleActionCommand,
	setup?: RuleActionCommand,
) {
	const actors = ["caster", "target"].map((id) => ({
		id, name: id, kind: "pc" as const, sheet,
		state: rule.initializeSessionState(sheet),
	}));
	let serial = 0;
	if (!rule.applyRuleAction) throw Error("Missing rule implementation");
	const issue = (action: RuleActionCommand) => rule.applyRuleAction!(action, {
		isGm: true, requested: false, hidden: false, ruleState: null,
		now: 10_000, automationLevel: "full",
		random: { random: () => 0.5, randomInt: (lo, hi) => Math.round((lo + hi) / 2) },
		newId: () => String(++serial),
		listCharacterIds: async () => actors.map(({ id }) => id),
		findCharacter: async (id) => actors.find((actor) => actor.id === id) ?? null,
		recentCheckEvents: async () => [],
	});
	if (setup) {
		const prepared = await issue(setup);
		for (const change of prepared.mutations ?? []) {
			const actor = actors.find(({ id }) => id === change.characterId);
			if (actor) actor.state = change.state;
		}
	}
	const response = await issue(command);
	const event = response.events?.find((item) =>
		item.kind === "rule" && item.ruleKind === "activity-used"
	);
	if (event?.kind !== "rule") throw Error("Missing activity receipt");
	return event.payload;
}

const reports = [];
for (const edition of [dnd5r, dnd5e]) {
	const packId = edition.SRD_PACK_ID;
	const directory = new URL("../content/" + packId + "/", import.meta.url);
	const pack = await readBundledContentPack(fileURLToPath(directory));
	const rows = pack.entries.map(({ value }) => {
		const row = ContentEntry.parse(value);
		return { ...row, packId, entryId: row.id };
	});
	const modern = packId === dnd5r.SRD_PACK_ID;
	const current = new Dnd5rRuleSystem();
	const legacy = new Dnd5eRuleSystem();
	(modern ? current : legacy).loadCatalog(rows);
	const selected = rows.filter(({ type }) => type === "spell" || type === "weapon");
	const modernCatalog = dnd5r.createCatalog(modern ? rows : []);
	const legacyCatalog = dnd5e.createCatalog(modern ? [] : rows);
	const catalog = modern ? modernCatalog : legacyCatalog;
	const excluded: string[] = [];
	const inventoryWeapons: string[] = [];
	const noActions: string[] = [];
	const rejected: { entry: string; activity: string; reason: string }[] = [];
	const manual = { summon: 0, "gm-adjudication": 0 };
	let cases = 0;
	let requiredSetup = 0;
	let activities = 0;
	for (const row of selected) {
		const source = { packId, entryId: row.id };
		const field = row.type === "weapon" ? "weaponIds" : "spellIds";
		const key = modern ? packId + "/" + row.id : dnd5e.selectionId(field, source);
		const equipped = {
			...edition.createBlankSheet(), level: 17, armorId: null, shield: false,
			spellcastingAbility: "int", maxHpOverride: 120, armorClassOverride: 15,
			spellSlotsOverride: [4, 3, 3, 3, 3, 2, 1, 1, 1],
			weaponIds: [], spellIds: [], [field]: [key],
		};
		// Some legacy magic weapons are available only through named inventory.
		const useInventory = field === "weaponIds" && !edition.CharacterSheet.safeParse(equipped).success;
		const carried = useInventory ? [{ name: row.name, quantity: 1 }] : [];
		const base = useInventory ? { ...equipped, weaponIds: [], inventory: carried } : equipped;
		if (!edition.CharacterSheet.safeParse(base).success) {
			excluded.push(row.name);
			continue;
		}
		if (useInventory) inventoryWeapons.push(row.name);
		const choices = (modern
			? dnd5r.sheetActivities(dnd5r.CharacterSheet.parse(base), modernCatalog)
			: dnd5e.sheetActivities(dnd5e.CharacterSheet.parse(base), legacyCatalog)
		).filter((choice) => choice.row.entryId === row.id);
		if (!choices.length) noActions.push(row.name);
		for (const { activity, id } of choices) {
			activities++;
			const inventory = (activity.consumption ?? []).flatMap((cost) => {
				if (cost.type !== "ammo" || !cost.item) return [];
				const item = catalog.entries.get((cost.item.packId ?? packId) + "/" + cost.item.entryId);
				if (!item) throw Error("Unresolved ammunition for " + row.name);
				return [{ name: item.name, quantity: 20 }];
			});
			const inputSheet = { ...base, inventory: [...carried, ...inventory] };
			const variants: Record<string, string | number>[] = [{}];
			const range = edition.rangeInFeet(activity.range);
			if (activity.type === "attack" && range && range.normal > 0) {
				variants.push(
					{ distanceFeet: range.normal, cover: "half" },
					{ distanceFeet: 5, cover: "three-quarters" },
				);
			}
			if (range?.long && range.long > range.normal) {
				variants.push({ distanceFeet: range.long, mode: "advantage" });
			}
			for (const extra of variants) {
				cases++;
				const command = {
					action: "activity-use", characterId: "caster",
					input: { source, activityId: id, targetIds: ["target"], ...extra },
				};
				try {
					const spell = modern && Object.values(dnd5r.DND5R_LIFECYCLE_SPELLS)
						.find((item) => item.entryId === row.id);
					let setup: RuleActionCommand | undefined;
					if (spell) {
						const initial = "setupActivityId" in spell ? spell.setupActivityId
							: "createActivityId" in spell ? spell.createActivityId : spell.castActivityId;
						const followUp = "consumeActivityId" in spell
							? id === spell.consumeActivityId : id !== initial;
						if (followUp) {
							setup = { ...command, input: { ...command.input, activityId: initial } };
							requiredSetup++;
						}
					}
					const payload = modern
						? await attempt(current, dnd5r.CharacterSheet.parse(inputSheet), command, setup)
						: await attempt(legacy, dnd5e.CharacterSheet.parse(inputSheet), command);
					const card = edition.ActivityCard.parse(payload);
					if (inventory.length && !card.ammoSpent?.amount) throw Error("Missing ammo debit");
					if (extra.distanceFeet !== undefined && card.distanceFeet !== extra.distanceFeet)
						throw Error("Wrong range on receipt");
					if (extra.cover !== undefined && !card.attacks.some((attack) => attack.cover === extra.cover))
						throw Error("Missing cover on target");
					if (activity.type === "summon" && card.manualResolution?.kind !== "summon")
						throw Error("Missing GM placement notice");
					if (card.manualResolution) manual[card.manualResolution.kind]++;
				} catch (error) {
					rejected.push({
						entry: row.name, activity: activity.name ?? id,
						reason: error instanceof Error ? error.message : String(error),
					});
				}
			}
		}
	}
	if (!cases || rejected.length) process.exitCode = 1;
	reports.push({
		packId, entries: selected.length, fromInventory: inventoryWeapons.length, excluded: excluded.length, noActions: noActions.length,
		activities, cases, requiredSetup, manual, accepted: cases - rejected.length, rejected,
		...(process.argv.includes("--details") && { inventoryWeapons, excludedEntries: excluded, withoutActions: noActions }),
	});
}
console.log(JSON.stringify(reports, null, 2));
