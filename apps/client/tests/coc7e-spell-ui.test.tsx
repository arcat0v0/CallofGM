import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";

const sent: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd";
	},
}));

const { CocStateEditor } = await import("../src/rules/coc7e/state-editor");
const { CocSessionSheet } = await import("../src/rules/coc7e/session-sheet");
const { Coc7eRuleEventCard } = await import("../src/rules/coc7e/spell-card");
const { formatCoc7eRuleEvent } = await import("../src/rules/coc7e/rule-events");

function typeValue(element: HTMLElement, value: string) {
	fireEvent.focusIn(element);
	const setter = Object.getOwnPropertyDescriptor(
		HTMLInputElement.prototype,
		"value",
	)?.set;
	setter?.call(element, value);
	fireEvent.input(element);
	fireEvent.keyUp(element);
}

const sheet = coc7e.normalizeCoc7eSheet({
	attributes: {
		str: 50,
		con: 60,
		siz: 60,
		dex: 50,
		app: 50,
		int: 60,
		pow: 60,
		edu: 50,
		luck: 50,
	},
	skills: {},
	spells: [
		{
			name: "测试护盾术",
			mpCost: "4",
			sanCost: "1d6",
			castingTime: "1 轮",
			effect: "测试法术效果",
		},
		{
			name: "测试仪式",
			mpCost: "视规模而定",
			sanCost: "1",
			castingTime: "10 分钟",
			effect: "手动代价测试",
		},
	],
});

function makeState(
	overrides?: Partial<coc7e.CharacterSessionState>,
): coc7e.CharacterSessionState {
	return coc7e.CharacterSessionState.parse({
		sessionId: "s1",
		characterId: "c1",
		hp: 12,
		maxHp: 12,
		mp: 12,
		maxMp: 12,
		san: 60,
		maxSan: 99,
		luck: 50,
		statuses: [],
		tags: [],
		growthMarks: [],
		hiddenGrowthMarks: [],
		sanity: coc7e.createInitialCoc7eSanityTracker(60),
		...overrides,
	});
}

function makeCharacter(
	state: coc7e.CharacterSessionState,
): SnapshotCharacter {
	return {
		characterId: "c1",
		name: "阿葵",
		kind: "pc",
		ruleId: "coc7e",
		currentExpressionKey: null,
		state,
		portraits: [],
		claim: null,
		sheet,
	} as SnapshotCharacter;
}

describe("CoC 7e Spell Casting & Recoverable History UI", () => {
	beforeEach(() => {
		sent.length = 0;
	});
	afterEach(cleanup);

	test("Player SessionSheet defaults to stats/combat and opens Spells tab to cast learned spell without GM controls", () => {
		const view = render(
			<CocSessionSheet
				target={makeCharacter(makeState())}
				characters={[makeCharacter(makeState())]}
				isGm={false}
				ruleState={null}
				search=""
				onSearchChange={() => {}}
				canPerform
				onPerform={() => {}}
			/>,
		);
		expect(view.getByRole("tab", { name: /近战与远程/ })).toBeTruthy();
		expect(view.queryByRole("region", { name: "法术施放与代价记录" })).toBeNull();
		fireEvent.mouseDown(view.getByRole("tab", { name: /法术/ }), { button: 0 });
		expect(view.getByRole("region", { name: "法术施放与代价记录" })).toBeTruthy();
		expect(view.queryByLabelText("暗卡发送（仅主持人可见）")).toBeNull();
		const castButtons = view.getAllByRole("button", { name: /施法发卡/ });
		fireEvent.click(castButtons[0]!);
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "spell-cast",
				characterId: "c1",
				input: { spellIndex: 0 },
			},
		});
	});

	test("GM StateEditor resolves manual cost with override and previews/executes drifted restore_before with overwrite confirmation", () => {
		const pendingManualState = makeState({
			spellState: {
				history: [
					{
						id: "cast-m",
						spellIndex: 1,
						spellName: "测试仪式",
						castingTime: "10 分钟",
						effect: "",
						mpCostRaw: "视规模而定",
						sanCostRaw: "1",
						hpCostRaw: "",
						powCostRaw: "",
						status: "pending",
						hidden: false,
					},
				],
			},
		});

		const panel = render(
			<CocStateEditor
				character={makeCharacter(pendingManualState)}
				onClose={() => {}}
			/>,
		);
		// Confirm button disabled until GM enters manual MP override
		const resolveBtn = panel.getByRole("button", {
			name: /确认扣费结算/,
		}) as HTMLButtonElement;
		expect(resolveBtn.disabled).toBe(true);

		const mpInput = panel.getByLabelText("测试仪式 MP 实扣覆盖");
		typeValue(mpInput, "6");
		expect(resolveBtn.disabled).toBe(false);
		fireEvent.click(resolveBtn);
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "spell-resolve",
				characterId: "c1",
				input: { castId: "cast-m", mpOverride: 6 },
			},
		});

		// Now render a resolved cast with MP drift (current MP 4 vs after MP 6)
		const driftedResolvedState = makeState({
			mp: 4,
			san: 59,
			sanity: {
				...coc7e.createInitialCoc7eSanityTracker(60),
				dailyLoss: 1,
			},
			spellState: {
				history: [
					{
						id: "cast-m",
						spellIndex: 1,
						spellName: "测试仪式",
						castingTime: "10 分钟",
						effect: "",
						mpCostRaw: "视规模而定",
						sanCostRaw: "1",
						hpCostRaw: "",
						powCostRaw: "",
						status: "resolved",
						hidden: false,
						applied: { mp: 6, san: 1, hp: 0, pow: 0 },
						before: { hp: 12, mp: 12, san: 60, dailyLoss: 0, maxSan: 99 },
						after: { hp: 12, mp: 6, san: 59, dailyLoss: 1, maxSan: 99 },
					},
				],
			},
		});

		panel.rerender(
			<CocStateEditor
				character={makeCharacter(driftedResolvedState)}
				onClose={() => {}}
			/>,
		);
		// Settled history is collapsed by default in GM editor; expand independently
		const spellHistoryToggle = panel.getByRole("button", {
			name: "展开或收起施法历史",
		});
		expect(spellHistoryToggle.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(spellHistoryToggle);
		expect(spellHistoryToggle.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(panel.getByRole("button", { name: /撤销预览/ }));
		// Safe mode is blocked due to MP drift
		const applyBtn = panel.getByRole("button", {
			name: /执行撤销/,
		}) as HTMLButtonElement;
		expect(applyBtn.disabled).toBe(true);
		expect(panel.getByText(/安全撤销已拦截/)).toBeTruthy();

		// Switch to restore_before -> still disabled until overwrite confirmation checked
		fireEvent.click(panel.getByRole("button", { name: "恢复前值" }));
		expect(applyBtn.disabled).toBe(true);
		fireEvent.click(panel.getByLabelText("确认覆盖结算后的资源变更"));
		expect(applyBtn.disabled).toBe(false);
		fireEvent.click(applyBtn);
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "spell-revert",
				characterId: "c1",
				input: {
					castId: "cast-m",
					mode: "restore_before",
					scope: { mp: true, san: true, hp: true },
					confirmOverwrite: true,
				},
			},
		});
	});

	test("Coc7eRuleEventCard dispatches spell-cast event and formatCoc7eRuleEvent formats spell steps", () => {
		const record: coc7e.Coc7eSpellCastRecord = {
			id: "cast-card-1",
			spellIndex: 0,
			spellName: "测试护盾术",
			castingTime: "1 轮",
			effect: "测试法术效果",
			mpCostRaw: "4",
			sanCostRaw: "1d6",
			hpCostRaw: "",
			powCostRaw: "",
			status: "pending",
			hidden: false,
		};
		const card = render(
			<Coc7eRuleEventCard
				event={{
					kind: coc7e.SPELL_CAST_EVENT_KIND,
					characterId: "c1",
					payload: {
						characterId: "c1",
						characterName: "阿葵",
						step: "cast",
						record,
					},
				}}
				isGm
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(card.getByText("测试护盾术")).toBeTruthy();
		expect(card.getByText("待 GM 结算")).toBeTruthy();

		expect(
			formatCoc7eRuleEvent({
				kind: coc7e.SPELL_CAST_EVENT_KIND,
				payload: {
					characterId: "c1",
					characterName: "阿葵",
					step: "cast",
					record,
				},
			}),
		).toEqual({
			speaker: "阿葵",
			body: "施放法术「测试护盾术」（待 GM 确认结算）",
		});
	});
});
