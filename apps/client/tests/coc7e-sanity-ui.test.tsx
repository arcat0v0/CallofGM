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

const { CocCheckPanel } = await import("../src/rules/coc7e/check-panel");
const { CocStateEditor } = await import("../src/rules/coc7e/state-editor");
const { CocSessionSheet } = await import("../src/rules/coc7e/session-sheet");
const { CocCheckCard } = await import("../src/rules/coc7e/check-card");
const { formatCoc7eRuleEvent } = await import("../src/rules/coc7e/rule-events");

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
	skills: { 侦查: 60 },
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
		san: 55,
		maxSan: 99,
		luck: 50,
		statuses: [],
		tags: [],
		growthMarks: [],
		hiddenGrowthMarks: [],
		sanity: {
			dailyStartSan: 60,
			dailyLoss: 5,
			dailyThresholdOverride: null,
			mythosGain: 0,
			firstMythosInsanityDone: false,
			activeFlow: null,
			history: [],
		},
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

describe("CoC 7e Sanity & Madness UI", () => {
	beforeEach(() => {
		sent.length = 0;
	});
	afterEach(cleanup);

	test("GM StateEditor drives pending_int -> bout -> end bout -> mythos -> reset & clear history", () => {
		const pendingState = makeState({
			sanity: {
				dailyStartSan: 60,
				dailyLoss: 5,
				dailyThresholdOverride: null,
				mythosGain: 0,
				firstMythosInsanityDone: false,
				activeFlow: {
					id: "flow-1",
					reason: "深潜者",
					lossExpression: "1/1d6",
					roll: 88,
					success: false,
					loss: 5,
					sanBefore: 60,
					sanAfter: 55,
					dailyLossAfter: 5,
					dailyThreshold: 12,
					phase: "pending_int",
					insanityKind: null,
					hidden: false,
				},
				history: [],
			},
		});

		const panel = render(
			<CocStateEditor character={makeCharacter(pendingState)} onClose={() => {}} />,
		);
		fireEvent.click(panel.getByRole("button", { name: /进行智力检定/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-int-check",
				characterId: "c1",
				input: { flowId: "flow-1" },
			},
		});

		// Transition to madness_pending and start realtime bout
		panel.rerender(
			<CocStateEditor
				character={makeCharacter(
					makeState({
						statuses: ["temp_insanity"],
						sanity: {
							...pendingState.sanity!,
							activeFlow: {
								...pendingState.sanity!.activeFlow!,
								phase: "madness_pending",
								insanityKind: "temporary",
							},
						},
					}),
				)}
				onClose={() => {}}
			/>,
		);
		const durationInput = panel.getByLabelText(
			"发作持续时间",
		) as HTMLInputElement;
		typeValue(durationInput, "4");
		expect(durationInput.value).toBe("4");
		fireEvent.click(panel.getByRole("button", { name: /开始疯狂发作/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-start-bout",
				characterId: "c1",
				input: { flowId: "flow-1", mode: "realtime", duration: 4 },
			},
		});

		// Transition to bout_active and end bout
		panel.rerender(
			<CocStateEditor
				character={makeCharacter(
					makeState({
						statuses: ["temp_insanity"],
						sanity: {
							...pendingState.sanity!,
							activeFlow: {
								...pendingState.sanity!.activeFlow!,
								phase: "bout_active",
								insanityKind: "temporary",
								bout: { mode: "realtime", duration: 4, unit: "rounds" },
							},
						},
					}),
				)}
				onClose={() => {}}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /结束发作/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-end-bout",
				characterId: "c1",
				input: { flowId: "flow-1", keepTempInsanity: false },
			},
		});

		// Transition to mythos_pending and finalize with +5 mythos
		panel.rerender(
			<CocStateEditor
				character={makeCharacter(
					makeState({
						sanity: {
							...pendingState.sanity!,
							activeFlow: {
								...pendingState.sanity!.activeFlow!,
								phase: "mythos_pending",
								insanityKind: "temporary",
							},
						},
					}),
				)}
				onClose={() => {}}
			/>,
		);
		fireEvent.click(panel.getByRole("button", { name: /完成结算/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-resolve-mythos",
				characterId: "c1",
				input: { flowId: "flow-1", gain: 5, keepHistory: true },
			},
		});

		// Reset daily tracking
		fireEvent.click(panel.getByRole("button", { name: /重置当日累计/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-reset-daily",
				characterId: "c1",
				input: { threshold: null },
			},
		});

		// History disclosure is collapsed by default and toggles independently
		const historyToggle = panel.getByRole("button", {
			name: "展开或收起理智遭遇历史",
		});
		expect(historyToggle.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(historyToggle);
		expect(historyToggle.getAttribute("aria-expanded")).toBe("true");
		expect(panel.getByText("暂无理智遭遇记录")).toBeTruthy();
	});

	test("Player SessionSheet shows skills and combat tab by default, opens Sanity tab via alert/tab for INT check, and hides GM controls", () => {
		const state = makeState({
			sanity: {
				dailyStartSan: 60,
				dailyLoss: 5,
				dailyThresholdOverride: null,
				mythosGain: 0,
				firstMythosInsanityDone: false,
				activeFlow: {
					id: "flow-p1",
					reason: "古神低语",
					lossExpression: "1/1d6",
					roll: 85,
					success: false,
					loss: 5,
					sanBefore: 60,
					sanAfter: 55,
					dailyLossAfter: 5,
					dailyThreshold: 12,
					phase: "pending_int",
					insanityKind: null,
					hidden: false,
				},
				history: [],
			},
		});
		const sheetView = render(
			<CocSessionSheet
				target={makeCharacter(state)}
				characters={[makeCharacter(state)]}
				isGm={false}
				ruleState={null}
				search=""
				onSearchChange={() => {}}
				canPerform
				onPerform={() => {}}
			/>,
		);
		// Default tab shows skills & combat tab immediately without sanity history pushing them down
		expect(sheetView.getByRole("tab", { name: /近战与远程/ })).toBeTruthy();
		expect(sheetView.queryByRole("region", { name: "理智与疯狂追踪" })).toBeNull();
		// Open Sanity tab via compact urgent alert button
		fireEvent.click(
			sheetView.getByRole("button", { name: /单次损失 ≥ 5，待智力检定/ }),
		);
		expect(sheetView.getByRole("region", { name: "理智与疯狂追踪" })).toBeTruthy();
		expect(sheetView.queryByRole("button", { name: /重置当日累计/ })).toBeNull();
		fireEvent.click(sheetView.getByRole("button", { name: /进行智力检定/ }));
		expect(sent.at(-1)).toEqual({
			type: "rule:action",
			payload: {
				action: "san-int-check",
				characterId: "c1",
				input: { flowId: "flow-p1" },
			},
		});
	});

	test("CocCheckCard displays SAN reason, daily summary and pending INT badge, and formatCoc7eRuleEvent formats san-flow", () => {
		const card = render(
			<CocCheckCard
				speakerName="阿葵"
				time="12:00"
				eventId={12}
				check={{
					skill: "理智",
					skillKey: "san",
					characterId: "c1",
					roll: 88,
					target: 60,
					difficulty: "regular",
					outcome: "failure",
					label: "失败",
					san: { before: 60, after: 55, loss: 5 },
					ruleResult: {
						characterId: "c1",
						sanBefore: 60,
						roll: 88,
						success: false,
						lossExpression: "1d6",
						loss: 5,
						sanAfter: 55,
						reason: "目睹星之彩",
						dailyLossAfter: 5,
						dailyThreshold: 12,
						triggeredPhase: "pending_int",
						insanityKind: null,
					},
				}}
			/>,
		);
		expect(card.getByText("目睹星之彩")).toBeTruthy();
		expect(card.getByText("当日累计 5 / 12")).toBeTruthy();
		expect(card.getByText("待智力检定")).toBeTruthy();

		const formatted = formatCoc7eRuleEvent({
			kind: coc7e.SAN_FLOW_EVENT_KIND,
			payload: {
				characterName: "阿葵",
				step: "bout-ended",
				boutMode: "realtime",
				boutDuration: 4,
				boutUnit: "rounds",
			},
		});
		expect(formatted).toEqual({
			speaker: "阿葵",
			body: "结束实时发作（1d10 轮）（记录 4 轮）",
		});
	});

	test("CocCheckPanel renders cleanly for characters", () => {
		const panel = render(
			<CocCheckPanel
				characters={[makeCharacter(makeState())]}
				ruleState={null}
				onClose={() => {}}
			/>,
		);
		expect(panel.container.textContent).toContain("阿葵");
	});
});
