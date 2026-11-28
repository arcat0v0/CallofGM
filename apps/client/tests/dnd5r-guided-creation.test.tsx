import { afterEach, expect, test } from "bun:test";
import { dnd5r } from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { DndGuidedCreation } from "@/rules/dnd5r/guided-creation";
import { DndGuidedLevel } from "@/rules/dnd5r/guided-level";

const packId = "dnd5r-srd";
const ref = (entryId: string) => ({ packId, entryId });
const rows = [
	{ entryId: "fighter", name: "Fighter", type: "class", data: { hitDie: 10, saves: ["str"], proficiencies: {}, levels: [{ level: 1 }, { level: 2 }] } },
	{ entryId: "soldier", name: "Soldier", type: "background", data: { abilities: ["str", "con", "dex"], proficiencies: {} } },
	{ entryId: "dwarf", name: "Dwarf", type: "species", data: { sizes: ["medium"], movement: { walk: 30 } } },
].map((row) => ({ ...row, packId }));
const catalog = dnd5r.createCatalog(rows);
const sheet = dnd5r.buildGuidedSheet({
	class: ref("fighter"), background: ref("soldier"), species: ref("dwarf"), size: "medium",
	increases: { str: 2, con: 1 }, method: "standard",
	scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
	classEquipment: "", backgroundEquipment: "", skills: [], languages: ["Dwarvish", "Elvish"],
	spells: [], masteries: [],
}, catalog);

const initialWidth = window.innerWidth;
afterEach(() => {
	cleanup();
	Object.defineProperty(window, "innerWidth", { value: initialWidth, configurable: true });
});

for (const width of [390, 1440]) {
	test("guided creation reaches details using the same choices at " + width + " pixels", () => {
		Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
		const validity: boolean[] = [];
		const view = render(<DndGuidedCreation sheet={sheet} catalog={catalog} onChange={() => undefined}
			onValidityChange={(valid) => validity.push(valid)} showValidation={false} />);
		expect(view.getByRole("heading", { name: "职业" })).toBeTruthy();
		for (const step of ["背景", "物种", "语言", "属性值", "职业选择", "人物详情"]) {
			fireEvent.click(view.getByRole("button", { name: "下一步" }));
			expect(view.getByRole("heading", { name: step })).toBeTruthy();
		}
		expect(validity.at(-1)).toBe(true);
		expect(view.getByRole("textbox", { name: "姓名" })).toBeTruthy();
	});

	test("guided leveling submits a server roll at " + width + " pixels", async () => {
		Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
		const actions: unknown[] = [];
		const view = render(<DndGuidedLevel sheet={sheet} catalog={catalog} onAction={async (action) => { actions.push(action); }} />);
		fireEvent.click(view.getByRole("button", { name: "提升一级" }));
		fireEvent.change(view.getByRole("combobox", { name: "生命值增加方式" }), { target: { value: "roll" } });
		await act(async () => { fireEvent.click(view.getByRole("button", { name: "确认升级" })); });
		expect(actions).toMatchObject([{ action: "level-up", hp: "roll", class: ref("fighter") }]);
	});
}
