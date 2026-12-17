import { afterEach, describe, expect, mock, test } from "bun:test";
import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Coc7eAttackCard } from "@/rules/coc7e/attack-card";
import { Coc7eAttackLauncher } from "@/rules/coc7e/attack-launcher";
import { usePlayStore } from "@/stores/play-store";

const sentCommands: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sentCommands.push({ type, payload });
		return "cmd-ranged-1";
	},
}));

function makeRangedCharacter(
	id: string,
	name: string,
	kind: "pc" | "npc",
	claim: SnapshotCharacter["claim"] = null,
	ammo = 4,
): SnapshotCharacter {
	const sheet = coc7e.normalizeCoc7eSheet({
		attributes: {
			str: 60,
			con: 60,
			siz: 60,
			dex: 50,
			app: 50,
			int: 50,
			pow: 50,
			edu: 50,
			luck: 60,
		},
		skills: { "射击(手枪)": 75 },
		weapons: [
			{
				name: "短管手枪",
				skillKey: "射击(手枪)",
				damage: "1d8",
				range: "6m",
				attacks: "1(3)",
				ammo: 6,
				malfunction: 98,
				impale: true,
				applyDamageBonus: false,
			},
		],
		armor: { name: "皮衣", value: 2, locations: "", penalty: 0 },
	});
	return {
		characterId: id,
		name,
		kind,
		ruleId: "coc7e",
		currentExpressionKey: null,
		portraits: [],
		claim,
		sheet,
		state: {
			schemaVersion: 1,
			sessionId: "sess-1",
			characterId: id,
			hp: 12,
			maxHp: 12,
			mp: 10,
			maxMp: 10,
			san: 50,
			maxSan: 99,
			luck: 60,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
			weaponAmmo: { "0": ammo },
		},
	};
}

const pc1 = makeRangedCharacter(
	"pc-1",
	"枪手",
	"pc",
	{
		role: "pc",
		holderKind: "user",
		holderId: "u-1",
		displayName: "玩家一",
	},
	4,
);
const npc1 = makeRangedCharacter("npc-1", "目标", "npc", null, 6);

afterEach(() => {
	cleanup();
	sentCommands.length = 0;
	usePlayStore.setState({
		ruleState: null,
		characters: [],
		messages: [],
		viewer: {
			isGm: false,
			seatRole: null,
			holderKind: null,
			holderId: null,
		},
	});
});

function typeValue(element: HTMLInputElement, value: string) {
	fireEvent.focusIn(element);
	const setter = Object.getOwnPropertyDescriptor(
		HTMLInputElement.prototype,
		"value",
	)?.set;
	setter?.call(element, value);
	fireEvent.input(element);
	fireEvent.keyUp(element);
}

describe("Coc7e ranged UI", () => {
	test("launcher previews extreme range at 12.17m vs 6m, supports reload and ranged attack-start", () => {
		const view = render(
			<Coc7eAttackLauncher
				attacker={pc1}
				characters={[pc1, npc1]}
				isGm={false}
				initialMode="ranged"
			/>,
		);

		expect(view.getByText("余弹 4 / 6")).toBeTruthy();

		// Reload button sends attack-reload
		fireEvent.click(view.getByRole("button", { name: "装填" }));
		expect(sentCommands[0]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-reload",
				characterId: "pc-1",
				input: { weaponIndex: 0 },
			},
		});

		// Enter distance 12.17 => extreme range + extreme difficulty preview
		const distInput = view.getByRole("textbox", {
			name: "目标距离（米）",
		}) as HTMLInputElement;
		typeValue(distInput, "12.17");
		expect(view.getByText("极远")).toBeTruthy();
		expect(view.getByText("极难")).toBeTruthy();

		// Toggle cover modifier & select target
		fireEvent.click(view.getByRole("button", { name: "掩护 -1" }));
		fireEvent.click(view.getByRole("button", { name: "目标" }));
		fireEvent.click(view.getByRole("button", { name: "发起远程攻击" }));

		expect(sentCommands[1]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 0,
					targetCharacterIds: ["npc-1"],
					distanceMeters: 12.17,
					modifiers: {
						aiming: false,
						cover: true,
						pointBlank: false,
						movingTarget: false,
						largeTarget: false,
						firingIntoMelee: false,
					},
					bonusDice: 0,
					penaltyDice: 0,
				},
			},
		});
	});

	test("ranged card shows extreme-difficulty luck spend (-23 for 38 -> 15) and sends shotId", () => {
		const card: coc7e.Coc7eAttackCard = {
			id: "ratk-1",
			mode: "ranged",
			phase: "resolved",
			hidden: false,
			attacker: { characterId: "pc-1", name: "枪手", kind: "pc" },
			target: { characterId: "npc-1", name: "目标", kind: "npc" },
			weapon: {
				weaponIndex: 0,
				name: "短管手枪",
				skillKey: "射击(手枪)",
				damage: "1d8",
				impale: true,
				applyDamageBonus: false,
				damageBonusMode: "none",
				range: "6m",
				malfunction: 98,
			},
			attackRoll: {
				characterId: "pc-1",
				skillKey: "射击(手枪)",
				targetValue: 75,
				difficulty: "extreme",
				bonusDice: 0,
				penaltyDice: 1,
				unitsDigit: 8,
				tensCandidates: [1, 3],
				roll: 38,
				outcome: "hard_success",
				success: false,
			},
			defense: null,
			winner: "none",
			damage: null,
			ranged: {
				fireMode: "single",
				ammoBefore: 6,
				ammoAfter: 5,
				ammoCapacity: 6,
				ammoSpent: 1,
				shots: [
					{
						shotId: "shot-1",
						index: 1,
						target: { characterId: "npc-1", name: "目标", kind: "npc" },
						distanceMeters: 12.17,
						rangeBand: "extreme",
						difficulty: "extreme",
						roundsFired: 1,
						malfunctioned: false,
						damageExpression: "1d8",
						roll: {
							characterId: "pc-1",
							skillKey: "射击(手枪)",
							targetValue: 75,
							difficulty: "extreme",
							bonusDice: 0,
							penaltyDice: 1,
							unitsDigit: 8,
							tensCandidates: [1, 3],
							roll: 38,
							outcome: "hard_success",
							success: false,
						},
						hitsCount: 0,
						extremeHits: 0,
						phase: "missed",
						damage: null,
					},
				],
			},
			createdAt: 1,
			updatedAt: 1,
		};

		usePlayStore.setState({
			characters: [pc1, npc1],
			ruleState: { attacks: [card] },
			viewer: {
				isGm: false,
				seatRole: "pc",
				holderKind: "user",
				holderId: "u-1",
			},
		});

		const view = render(
			<Coc7eAttackCard
				event={{
					kind: coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
					payload: { attackId: "ratk-1", snapshot: card },
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);

		const luckBtn = view.getByRole("button", { name: /−23 · 极难成功/ });
		fireEvent.click(luckBtn);
		expect(sentCommands[0]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-spend-luck",
				characterId: "pc-1",
				input: {
					attackId: "ratk-1",
					side: "attack",
					points: 23,
					shotId: "shot-1",
				},
			},
		});
	});

	test("switching from melee to ranged preselects handgun, disables full_auto on 1(3), enforces single target, and defaults full_auto rounds to skill/10 (7)", () => {
		const multiWeaponSheet = coc7e.normalizeCoc7eSheet({
			attributes: {
				str: 60,
				con: 60,
				siz: 60,
				dex: 50,
				app: 50,
				int: 50,
				pow: 50,
				edu: 50,
				luck: 60,
			},
			skills: { "格斗(斗殴)": 70, "射击(手枪)": 75, "射击(冲锋枪)": 75 },
			weapons: [
				{
					name: "练习棍",
					skillKey: "格斗(斗殴)",
					damage: "1d6",
					range: "接触",
					attacks: "1",
					ammo: null,
					malfunction: null,
					impale: false,
					applyDamageBonus: true,
				},
				{
					name: "短管手枪",
					skillKey: "射击(手枪)",
					damage: "1d8",
					range: "15m",
					attacks: "1(3)",
					ammo: 6,
					malfunction: 98,
					impale: true,
					applyDamageBonus: false,
				},
				{
					name: "冲锋枪",
					skillKey: "射击(冲锋枪)",
					damage: "1d10",
					range: "20m",
					attacks: "1(2)or全自动",
					ammo: 30,
					malfunction: 96,
					impale: true,
					applyDamageBonus: false,
				},
			],
		});
		const pcMulti: SnapshotCharacter = {
			...pc1,
			sheet: multiWeaponSheet,
			state: { ...(pc1.state as Record<string, unknown>), weaponAmmo: {} },
		};
		const npc2 = makeRangedCharacter("npc-2", "目标二", "npc", null, 6);

		const view = render(
			<Coc7eAttackLauncher
				attacker={pcMulti}
				characters={[pcMulti, npc1, npc2]}
				isGm={false}
				initialMode="melee"
			/>,
		);

		// Switch to ranged => automatically selects weapon 1 (短管手枪) instead of 练习棍
		fireEvent.click(view.getByRole("button", { name: "远程 / 投掷" }));
		expect(
			(view.getByRole("button", { name: "全自动" }) as HTMLButtonElement)
				.disabled,
		).toBe(true);
		expect(
			(view.getByRole("button", { name: "点射" }) as HTMLButtonElement).disabled,
		).toBe(true);
		expect(view.getByText("当前模式仅可选择 1 名目标")).toBeTruthy();

		// Clicking target 1 then target 2 in single mode keeps only target 2
		fireEvent.click(view.getByRole("button", { name: "目标" }));
		fireEvent.click(view.getByRole("button", { name: "目标二" }));
		fireEvent.click(view.getByRole("button", { name: "发起远程攻击" }));
		expect(sentCommands[0]).toMatchObject({
			type: "rule:action",
			payload: {
				action: "attack-start",
				input: {
					mode: "ranged",
					fireMode: "single",
					weaponIndex: 1,
					targetCharacterIds: ["npc-2"],
				},
			},
		});

		fireEvent.click(view.getByRole("button", { name: "多次射击" }));
		fireEvent.click(view.getByRole("button", { name: "目标" }));
		expect(view.getByText(/目标二 → 目标 → 目标二/)).toBeTruthy();
		expect(view.getByText("预计耗弹 3 发")).toBeTruthy();
		const shoot = view.getByRole("button", { name: "发起远程攻击" }) as HTMLButtonElement;
		fireEvent.click(shoot);
		expect(sentCommands[1]).toMatchObject({
			payload: { input: { shotCount: 3, targetCharacterIds: ["npc-2", "npc-1"] } },
		});
		typeValue(view.getByLabelText("射击次数 / 轮数") as HTMLInputElement, "4");
		expect(shoot.disabled).toBe(true);

		// Direct SMG launcher => full_auto defaults to 7 rounds (skill 75 => floor(75/10)=7)
		view.unmount();
		const smgView = render(
			<Coc7eAttackLauncher
				attacker={pcMulti}
				characters={[pcMulti, npc1, npc2]}
				isGm={false}
				initialMode="ranged"
				initialWeaponIndex={2}
			/>,
		);
		fireEvent.click(smgView.getByRole("button", { name: "全自动" }));
		const roundsInput = smgView.getByLabelText("单轮耗弹数") as HTMLInputElement;
		expect(roundsInput.value).toBe("7");
		fireEvent.click(smgView.getByRole("button", { name: "目标二" }));
		fireEvent.click(smgView.getByRole("button", { name: "目标" }));
		expect(smgView.getByText(/目标数超过射击次数/)).toBeTruthy();
		const volleys = smgView.getByLabelText("射击次数 / 轮数") as HTMLInputElement;
		typeValue(volleys, "5");
		expect(smgView.getByText(/本次需要 35 发/)).toBeTruthy();
		typeValue(volleys, "2");
		expect(smgView.getByText("预计耗弹 14 发")).toBeTruthy();
	});
});
