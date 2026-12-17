import { afterEach, describe, expect, mock, test } from "bun:test";
import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { setActiveMapSession } from "@/features/map/active-session";
import { Coc7eAttackCard } from "@/rules/coc7e/attack-card";
import { Coc7eAttackLauncher } from "@/rules/coc7e/attack-launcher";
import { usePlayStore } from "@/stores/play-store";

const sentCommands: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sentCommands.push({ type, payload });
		return "cmd-1";
	},
}));

function makeSnapshotCharacter(
	id: string,
	name: string,
	kind: "pc" | "npc",
	claim: SnapshotCharacter["claim"] = null,
	luck = 60,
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
			luck,
		},
		skills: { "格斗(斗殴)": 75, 闪避: 60 },
		weapons: [
			{
				name: "训练短棍",
				skillKey: "格斗(斗殴)",
				damage: "1d6",
				range: "接触",
				attacks: "1",
				ammo: null,
				malfunction: null,
				impale: false,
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
			luck,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
		},
	};
}

const pc1 = makeSnapshotCharacter("pc-1", "调查员", "pc", {
	role: "pc",
	holderKind: "user",
	holderId: "u-1",
	displayName: "玩家一",
});
const npc1 = makeSnapshotCharacter("npc-1", "敌人", "npc", null, 40);

afterEach(() => {
	cleanup();
	sentCommands.length = 0;
	setActiveMapSession(null);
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

describe("Coc7eAttackLauncher", () => {
	test("prefills target from active map targets and sends attack-start command", () => {
		const fakeSession = {
			engine: {
				getTargets: () => ["tok-npc-1"],
				events: { on: () => () => {} },
			},
			store: {
				getDocs: () => [{ id: "tok-npc-1", characterId: "npc-1" }],
				subscribe: () => () => {},
			},
		};
		setActiveMapSession(fakeSession as never);

		const view = render(
			<Coc7eAttackLauncher
				attacker={pc1}
				characters={[pc1, npc1]}
				isGm={false}
			/>,
		);

		expect(view.getByText("地图已选目标")).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "发起近战攻击" }));

		expect(sentCommands).toHaveLength(1);
		expect(sentCommands[0]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-start",
				characterId: "pc-1",
				input: {
					mode: "melee",
					weaponIndex: 0,
					targetCharacterId: "npc-1",
					bonusDice: 0,
					penaltyDice: 0,
				},
			},
		});
	});
});

describe("Coc7eAttackCard", () => {
	test("renders awaiting defense for defending PC and submits dodge", () => {
		const card: coc7e.Coc7eAttackCard = {
			id: "atk-1",
			mode: "melee",
			phase: "awaiting_defense",
			hidden: false,
			attacker: { characterId: "npc-1", name: "敌人", kind: "npc" },
			target: { characterId: "pc-1", name: "调查员", kind: "pc" },
			weapon: {
				weaponIndex: 0,
				name: "训练短棍",
				skillKey: "格斗(斗殴)",
				damage: "1d6",
				impale: false,
				applyDamageBonus: false,
				damageBonusMode: "none",
				range: "接触",
				malfunction: null,
			},
			attackRoll: {
				characterId: "npc-1",
				skillKey: "格斗(斗殴)",
				targetValue: 75,
				difficulty: "regular",
				bonusDice: 0,
				penaltyDice: 0,
				unitsDigit: 6,
				tensCandidates: [6],
				roll: 66,
				outcome: "regular_success",
				success: true,
			},
			defense: null,
			winner: "pending",
			damage: null,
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
					payload: { attackId: "atk-1", snapshot: card },
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);

		fireEvent.click(view.getByRole("button", { name: "确认防守" }));
		expect(sentCommands[0]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-defend",
				characterId: "pc-1",
				input: {
					attackId: "atk-1",
					choice: "dodge",
					bonusDice: 0,
					penaltyDice: 0,
				},
			},
		});
	});

	test("GM sees armor & apply damage button on damage_rolled; non-GM does not", () => {
		const card: coc7e.Coc7eAttackCard = {
			id: "atk-2",
			mode: "melee",
			phase: "damage_rolled",
			hidden: false,
			attacker: { characterId: "npc-1", name: "敌人", kind: "npc" },
			target: { characterId: "pc-1", name: "调查员", kind: "pc" },
			weapon: {
				weaponIndex: 0,
				name: "训练短棍",
				skillKey: "格斗(斗殴)",
				damage: "1d6",
				impale: false,
				applyDamageBonus: false,
				damageBonusMode: "none",
				range: "接触",
				malfunction: null,
			},
			attackRoll: {
				characterId: "npc-1",
				skillKey: "格斗(斗殴)",
				targetValue: 75,
				difficulty: "regular",
				bonusDice: 0,
				penaltyDice: 0,
				unitsDigit: 6,
				tensCandidates: [6],
				roll: 66,
				outcome: "regular_success",
				success: true,
			},
			defense: { choice: "none", weapon: null, roll: null, decidedAt: 2 },
			winner: "attacker",
			damage: {
				dealerCharacterId: "npc-1",
				dealerName: "敌人",
				targetCharacterId: "pc-1",
				targetName: "调查员",
				weaponName: "训练短棍",
				expression: "1d6",
				detail: "1d6=[5]",
				rawTotal: 5,
				extreme: false,
				impale: false,
				armorDefault: 2,
				applied: false,
			},
			createdAt: 1,
			updatedAt: 3,
		};

		// Non-GM view: no apply button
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
		const playerView = render(
			<Coc7eAttackCard
				event={{
					kind: coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
					payload: { attackId: "atk-2", snapshot: card },
				}}
				isGm={false}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(playerView.queryByRole("button", { name: "应用伤害" })).toBeNull();
		expect(playerView.getByText("等待主持人应用伤害…")).toBeTruthy();
		playerView.unmount();

		// GM view: armor prefilled to 2, apply sends attack-apply-damage
		usePlayStore.setState({
			viewer: {
				isGm: true,
				seatRole: null,
				holderKind: "user",
				holderId: "gm-1",
			},
		});
		const gmView = render(
			<Coc7eAttackCard
				event={{
					kind: coc7e.COC7E_COMBAT_ATTACK_EVENT_KIND,
					payload: { attackId: "atk-2", snapshot: card },
				}}
				isGm={true}
				results={new Map()}
				pendingIds={new Set()}
				respond={() => {}}
			/>,
		);
		expect(gmView.getByText("预计扣血 3")).toBeTruthy();
		fireEvent.click(gmView.getByRole("button", { name: "应用伤害" }));
		expect(sentCommands[0]).toEqual({
			type: "rule:action",
			payload: {
				action: "attack-apply-damage",
				characterId: "pc-1",
				input: {
					attackId: "atk-2",
					armor: 2,
					ignoreArmor: false,
				},
			},
		});
	});
});
