import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import type {
	coc7e,
	dnd5e,
	dnd5r,
	SnapshotCharacter,
	TurnTrackerView,
} from "@cogm/shared";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";

const sent: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd";
	},
}));

const { EndEncounterButton } = await import(
	"../src/features/turn-tracker/end-encounter-button"
);
const { Coc7eTurnTrackerControls } = await import(
	"../src/rules/coc7e/encounter-controls"
);
const { DndTurnTrackerControls: Dnd5rTurnTrackerControls } = await import(
	"../src/rules/dnd5r/encounter-controls"
);
const { DndTurnTrackerControls: Dnd5eTurnTrackerControls } = await import(
	"../src/rules/dnd5e/encounter-controls"
);

function makeCharacters(ruleId: string): SnapshotCharacter[] {
	return ["a", "b"].map(
		(id): SnapshotCharacter =>
			({
				characterId: id,
				name: `角色${id}`,
				kind: "pc",
				ruleId,
				currentExpressionKey: null,
				state: null,
				portraits: [],
				claim: null,
				sheet: null,
			}) as SnapshotCharacter,
	);
}

const activeView: TurnTrackerView = {
	mode: "initiative",
	round: 1,
	active: true,
	combatants: [
		{
			id: "a",
			characterId: "a",
			tokenId: null,
			name: "角色a",
			kind: "pc",
			hidden: false,
			acting: true,
			order: 15,
			badges: [],
		},
	],
};

const coc7eState: coc7e.Coc7eEncounterState = {
	round: 1,
	turnIndex: 0,
	combatants: [
		{
			characterId: "a",
			name: "角色a",
			kind: "pc",
			dex: 60,
			firearmReady: false,
			hidden: false,
		},
	],
};

const dnd5rState: dnd5r.EncounterState = {
	round: 1,
	turnIndex: 0,
	combatants: [
		{
			characterId: "a",
			name: "角色a",
			kind: "pc",
			initiative: 15,
			dex: 14,
			hidden: false,
			delayed: false,
		},
	],
};

const dnd5eState: dnd5e.EncounterState = {
	round: 1,
	turnIndex: 0,
	combatants: [
		{
			characterId: "a",
			name: "角色a",
			kind: "pc",
			initiative: 15,
			dex: 14,
			hidden: false,
			delayed: false,
		},
	],
};

beforeEach(() => {
	sent.length = 0;
});

afterEach(() => {
	cleanup();
});

describe("EndEncounterButton", () => {
	test("cancel and Escape do not trigger onConfirm; confirm fires once; disabled/lost canEnd blocks and auto-closes", () => {
		const onConfirm = mock(() => {});
		const view = render(
			<EndEncounterButton label="结束战斗" canEnd onConfirm={onConfirm} />,
		);

		// 点击触发按钮弹出确认框，不直接执行
		fireEvent.click(view.getByRole("button", { name: "结束战斗" }));
		const dialog = view.getByRole("alertdialog");
		expect(dialog.textContent).toContain("确认结束战斗？");
		expect(dialog.textContent).toContain("将结束本场战斗并清除当前行动顺序。");
		expect(onConfirm).not.toHaveBeenCalled();

		// 点击取消不触发
		fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();

		// 按 Esc 关闭不触发
		fireEvent.click(view.getByRole("button", { name: "结束战斗" }));
		const dialog2 = view.getByRole("alertdialog");
		fireEvent.keyDown(dialog2, { key: "Escape" });
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();

		// 打开后失去权限/战斗消失（canEnd -> false）：确认框自动关闭，且禁用触发按钮
		fireEvent.click(view.getByRole("button", { name: "结束战斗" }));
		expect(view.getByRole("alertdialog")).toBeTruthy();
		view.rerender(
			<EndEncounterButton label="结束战斗" canEnd={false} onConfirm={onConfirm} />,
		);
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(
			(view.getByRole("button", { name: "结束战斗" }) as HTMLButtonElement).disabled,
		).toBe(true);
		fireEvent.click(view.getByRole("button", { name: "结束战斗" }));
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();

		// 恢复权限后确认，连续点击确认按钮也只触发一次
		view.rerender(
			<EndEncounterButton label="结束战斗" canEnd onConfirm={onConfirm} />,
		);
		fireEvent.click(view.getByRole("button", { name: "结束战斗" }));
		const confirmBtn = within(view.getByRole("alertdialog")).getByRole("button", {
			name: "确认结束战斗",
		});
		fireEvent.click(confirmBtn);
		fireEvent.click(confirmBtn);
		expect(onConfirm).toHaveBeenCalledTimes(1);
		expect(view.queryByRole("alertdialog")).toBeNull();
	});

	test("auto-focuses Cancel on open, traps Tab inside alertdialog, and restores focus to trigger on Cancel and Escape", async () => {
		const onConfirm = mock(() => {});
		const view = render(
			<div>
				<button type="button">下一位</button>
				<EndEncounterButton label="结束战斗" canEnd onConfirm={onConfirm} />
				<button type="button">持枪就绪</button>
			</div>,
		);

		const trigger = view.getByRole("button", { name: "结束战斗" });
		trigger.focus();
		expect(document.activeElement === trigger).toBe(true);

		// 打开确认框：自动聚焦到「取消」按钮，背景按钮不保留焦点
		fireEvent.click(trigger);
		const dialog = view.getByRole("alertdialog");
		const cancelBtn = within(dialog).getByRole("button", { name: "取消" });
		const confirmBtn = within(dialog).getByRole("button", { name: "确认结束战斗" });
		expect(document.activeElement === cancelBtn).toBe(true);

		// Tab 限制在对话框内循环，不能移到背景「持枪就绪」或「下一位」
		confirmBtn.focus();
		fireEvent.keyDown(confirmBtn, { key: "Tab" });
		expect(dialog.contains(document.activeElement)).toBe(true);
		expect(document.activeElement === cancelBtn).toBe(true);

		fireEvent.keyDown(cancelBtn, { key: "Tab", shiftKey: true });
		expect(dialog.contains(document.activeElement)).toBe(true);
		expect(document.activeElement === confirmBtn).toBe(true);

		// 按 Esc 关闭：不触发 onConfirm 且回焦到触发按钮
		fireEvent.keyDown(confirmBtn, { key: "Escape" });
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();
		await waitFor(() => expect(document.activeElement === trigger).toBe(true));

		// 再次打开后点取消：不触发 onConfirm 且回焦到触发按钮
		fireEvent.click(trigger);
		const dialog2 = view.getByRole("alertdialog");
		const cancelBtn2 = within(dialog2).getByRole("button", { name: "取消" });
		expect(document.activeElement === cancelBtn2).toBe(true);
		fireEvent.click(cancelBtn2);
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(onConfirm).not.toHaveBeenCalled();
		await waitFor(() => expect(document.activeElement === trigger).toBe(true));
	});
});

describe("Three rules encounter-controls share end-combat confirmation", () => {
	const cases = [
		{
			name: "CoC7",
			Component: Coc7eTurnTrackerControls,
			ruleId: "coc7e",
			state: coc7eState,
			triggerLabel: "结束战斗",
			confirmLabel: "确认结束战斗",
		},
		{
			name: "D&D 2024 (dnd5r)",
			Component: Dnd5rTurnTrackerControls,
			ruleId: "dnd5r",
			state: dnd5rState,
			triggerLabel: "结束遭遇",
			confirmLabel: "确认结束遭遇",
		},
		{
			name: "D&D 2014 (dnd5e)",
			Component: Dnd5eTurnTrackerControls,
			ruleId: "dnd5e",
			state: dnd5eState,
			triggerLabel: "结束遭遇",
			confirmLabel: "确认结束遭遇",
		},
	] as const;

	for (const entry of cases) {
		test(`${entry.name}: requires confirmation, supports cancel/Esc, sends encounter-end once, and aborts if fight ends or GM loses permission`, () => {
			const characters = makeCharacters(entry.ruleId);
			const { Component } = entry;
			const rendered = render(
				<Component
					view={activeView}
					isGm
					characters={characters}
					ownCharacterIds={[]}
					ruleState={entry.state}
				/>,
			);

			// 误点结束按钮：只弹确认框，不直接发 encounter-end
			fireEvent.click(rendered.getByRole("button", { name: entry.triggerLabel }));
			const dialog = rendered.getByRole("alertdialog");
			expect(dialog.textContent).toContain("将结束本场战斗并清除当前行动顺序。");
			expect(sent).toHaveLength(0);

			// 取消不发送
			fireEvent.click(within(dialog).getByRole("button", { name: "取消" }));
			expect(rendered.queryByRole("alertdialog")).toBeNull();
			expect(sent).toHaveLength(0);

			// Esc 不发送
			fireEvent.click(rendered.getByRole("button", { name: entry.triggerLabel }));
			fireEvent.keyDown(rendered.getByRole("alertdialog"), { key: "Escape" });
			expect(rendered.queryByRole("alertdialog")).toBeNull();
			expect(sent).toHaveLength(0);

			// 确认弹窗打开时战斗已消失（view.active=false）：自动关闭且不发送
			fireEvent.click(rendered.getByRole("button", { name: entry.triggerLabel }));
			expect(rendered.getByRole("alertdialog")).toBeTruthy();
			rendered.rerender(
				<Component
					view={{ ...activeView, active: false }}
					isGm
					characters={characters}
					ownCharacterIds={[]}
					ruleState={null}
				/>,
			);
			expect(rendered.queryByRole("alertdialog")).toBeNull();
			expect(sent).toHaveLength(0);

			// 恢复进行中后，若弹窗打开时失去 GM 权限：自动卸载且不发送
			rendered.rerender(
				<Component
					view={activeView}
					isGm
					characters={characters}
					ownCharacterIds={[]}
					ruleState={entry.state}
				/>,
			);
			fireEvent.click(rendered.getByRole("button", { name: entry.triggerLabel }));
			expect(rendered.getByRole("alertdialog")).toBeTruthy();
			rendered.rerender(
				<Component
					view={activeView}
					isGm={false}
					characters={characters}
					ownCharacterIds={[]}
					ruleState={entry.state}
				/>,
			);
			expect(rendered.queryByRole("alertdialog")).toBeNull();
			expect(sent).toHaveLength(0);

			// 恢复 GM 后明确确认：只发一次原规则动作 encounter-end
			rendered.rerender(
				<Component
					view={activeView}
					isGm
					characters={characters}
					ownCharacterIds={[]}
					ruleState={entry.state}
				/>,
			);
			fireEvent.click(rendered.getByRole("button", { name: entry.triggerLabel }));
			fireEvent.click(
				within(rendered.getByRole("alertdialog")).getByRole("button", {
					name: entry.confirmLabel,
				}),
			);
			expect(sent).toEqual([
				{ type: "rule:action", payload: { action: "encounter-end" } },
			]);
		});
	}
});
