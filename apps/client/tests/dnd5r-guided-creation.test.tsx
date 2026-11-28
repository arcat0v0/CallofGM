import { afterEach, expect, test } from "bun:test";
import { useState } from "react";
import { dnd5r } from "@cogm/shared";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import { Choices, DndGuidedCreation, IncreaseInputs } from "@/rules/dnd5r/guided-creation";
import { DndGuidedLevel } from "@/rules/dnd5r/guided-level";

const packId = "dnd5r-srd";
const ref = (entryId: string) => ({ packId, entryId });
const rows = [
	{ entryId: "fighter", name: "Fighter", type: "class", data: { hitDie: 10, saves: ["str"], proficiencies: {}, levels: [{ level: 1 }, { level: 2 }] } },
	{ entryId: "soldier", name: "Soldier", type: "background", data: { abilities: ["str", "con", "dex"], proficiencies: { tools: ["art:calligrapher"] }, startingOptions: [{ label: "gold", gold: 50, items: [] }] } },
	{ entryId: "phbtulCalligraph", name: "Calligrapher's Supplies", type: "tool", data: { category: "artisan" } },
	{ entryId: "dwarf", name: "Dwarf", type: "species", data: { sizes: ["medium"], movement: { walk: 30 } } },
].map((row) => ({ ...row, packId }));
const catalog = dnd5r.createCatalog(rows);
const sheet = dnd5r.buildGuidedSheet({
	class: ref("fighter"), background: ref("soldier"), species: ref("dwarf"), size: "medium",
	increases: { str: 2, con: 1 }, method: "standard",
	scores: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 },
	classEquipment: "", backgroundEquipment: "gold", skills: [], languages: ["Dwarvish", "Elvish"],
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
		fireEvent.keyDown(view.getByRole("combobox", { name: "生命值增加方式" }), { key: "Enter" });
		fireEvent.click(await view.findByRole("option", { name: "掷骰" }));
		await act(async () => { fireEvent.click(view.getByRole("button", { name: "确认升级" })); });
		expect(actions).toMatchObject([{ action: "level-up", hp: "roll", class: ref("fighter") }]);
	});
}

test("background increases use constrained modes and named ability choices", () => {
	const view = render(<IncreasesHarness />);
	const groups = () => view.container.querySelectorAll('[data-slot="toggle-group"]');
	fireEvent.click(within(groups()[1] as HTMLElement).getByText("力量"));
	fireEvent.click(within(groups()[2] as HTMLElement).getByText("体质"));
	expect(view.getByText('{"str":2,"con":1}')).toBeTruthy();
	fireEvent.click(view.getByText("+1 / +1 / +1"));
	for (const name of ["力量", "敏捷", "体质"]) fireEvent.click(within(groups()[1] as HTMLElement).getByText(name));
	expect(view.getByText('{"str":1,"dex":1,"con":1}')).toBeTruthy();
	expect(view.queryByRole("spinbutton")).toBeNull();
});

function IncreasesHarness() {
	const [value, setValue] = useState<dnd5r.CreationPlan["increases"]>({});
	return <><IncreaseInputs background allowed={["str", "dex", "con"]} value={value} onChange={setValue} />
		<output>{JSON.stringify(value)}</output></>;
}

test("long option lists can be searched without losing selected options", () => {
	const options = Array.from({ length: 12 }, (_, index) => ({ value: String(index), label: "Spell " + index }));
	const view = render(<Choices label="法术" options={options} selected={["0"]} onChange={() => {}} />);
	fireEvent.input(view.getByRole("searchbox"), { target: { value: "Spell 11" } });
	expect(view.queryByRole("checkbox", { name: "Spell 0" })).toBeNull();
	expect(view.getByRole("checkbox", { name: "Spell 11" })).toBeTruthy();
	fireEvent.input(view.getByRole("searchbox"), { target: { value: "" } });
	expect(view.getByRole("checkbox", { name: "Spell 0" }).getAttribute("aria-checked")).toBe("true");
});

test("background names come from the pack and the gold choice keeps its localized label", () => {
	const view = render(<DndGuidedCreation sheet={sheet} catalog={catalog} onChange={() => undefined}
		onValidityChange={() => undefined} showValidation={false} />);
	fireEvent.click(view.getByRole("button", { name: "下一步" }));
	expect(view.getByText(/Calligrapher's Supplies/)).toBeTruthy();
	expect(view.getByRole("combobox", { name: "起始装备" }).textContent).toContain("金币选项 · 50 金币");
	expect(view.container.textContent).not.toContain("art:calligrapher");
	expect(view.container.textContent).not.toContain("gold");
});
