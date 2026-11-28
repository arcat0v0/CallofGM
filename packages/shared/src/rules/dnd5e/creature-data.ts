import type { AbilityScores, AttackDamage } from "./sheet";
import type { Ability, DamageType, Skill } from "./gameplay";

interface CreatureEntry {
	name: string;
	cr: string;
	abilities: AbilityScores;
	armorClass: number;
	maxHp: number;
	speed: number;
	initiative: number;
	passivePerception?: number;
	attacks: readonly {
		id: string;
		name: string;
		attackBonus: number;
		damageBonus: number;
		damage: AttackDamage;
	}[];
	saves?: Partial<Record<Ability, number>>;
	skills?: Partial<Record<Skill, number>>;
	immunities?: readonly DamageType[];
	vulnerabilities?: readonly DamageType[];
}

export const CREATURES: Readonly<Record<string, CreatureEntry>> = {
	goblin: {
		name: "Goblin",
		cr: "1/4",
		abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
		armorClass: 15,
		maxHp: 7,
		speed: 30,
		initiative: 2,
		passivePerception: 9,
		skills: { stealth: 6 },
		attacks: [
			{
				id: "scimitar",
				name: "Scimitar",
				attackBonus: 4,
				damageBonus: 2,
				damage: { count: 1, sides: 6, type: "slashing" },
			},
			{
				id: "shortbow",
				name: "Shortbow",
				attackBonus: 4,
				damageBonus: 2,
				damage: { count: 1, sides: 6, type: "piercing" },
			},
		],
	},
};
