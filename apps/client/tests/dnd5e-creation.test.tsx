import { afterEach, expect, test } from "bun:test";
import { fireEvent, render, cleanup } from "@testing-library/react";
import { useState } from "react";
import { dnd5e } from "@cogm/shared";
import { DndCharacterCreationEditor } from "../src/rules/dnd5e/character-creation-editor";

afterEach(cleanup);

test("guided creation and reversible level-up work in a phone-width editor", () => {
	function Example() {
		const [sheet, setSheet] = useState<unknown>(dnd5e.createBlankSheet());
		return (
			<div style={{ width: 375 }}>
				<DndCharacterCreationEditor
					sheet={sheet}
					showValidation
					onValidityChange={() => undefined}
					onChange={setSheet}
				/>
			</div>
		);
	}
	const view = render(<Example />);
	expect(view.getByRole("navigation", { name: "建卡步骤" })).toBeDefined();
	expect(view.getByLabelText("属性生成方式")).toBeDefined();
	fireEvent.click(view.getByRole("button", { name: "引导升级" }));
	expect(view.getByLabelText("生命值增长方式")).toBeDefined();
	fireEvent.click(view.getByRole("button", { name: "应用升级" }));
	expect(view.getByRole("button", { name: "撤销最近一级" })).toBeDefined();
	fireEvent.click(view.getByRole("button", { name: "撤销最近一级" }));
	expect(view.queryByRole("button", { name: "撤销最近一级" })).toBeNull();
});
