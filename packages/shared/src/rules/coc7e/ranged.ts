import { z } from "zod";
import { MAX_WEAPON_AMMO } from "./ammo";
import { mapDistance } from "../../map/distance-unit";
import { CheckDifficulty, type CheckOutcome } from "./check";

/** `rule:event` 的 kind：武器装填 */
export const COC7E_WEAPON_RELOADED_EVENT_KIND = "weapon-reloaded";
export const MAX_ATTACK_SHOTS = 6;

export const Coc7eRangeBand = z.enum([
	"unspecified",
	"point_blank",
	"normal",
	"long",
	"extreme",
	"out_of_range",
]);
export type Coc7eRangeBand = z.infer<typeof Coc7eRangeBand>;

export const Coc7eFireMode = z.enum([
	"single",
	"multi_shot",
	"burst",
	"full_auto",
	"thrown",
]);
export type Coc7eFireMode = z.infer<typeof Coc7eFireMode>;

export const Coc7eRangedModifiers = z.object({
	aiming: z.boolean().default(false),
	cover: z.boolean().default(false),
	pointBlank: z.boolean().default(false),
	movingTarget: z.boolean().default(false),
	largeTarget: z.boolean().default(false),
	firingIntoMelee: z.boolean().default(false),
});
export type Coc7eRangedModifiers = z.infer<typeof Coc7eRangedModifiers>;

export const Coc7eWeaponReloadedPayload = z.object({
	characterName: z.string(),
	weaponName: z.string(),
	/** 历史旧事件可能带有以下字段；新事件不再在公屏暴露精确弹量 */
	ammoBefore: z.number().int().min(0).max(MAX_WEAPON_AMMO).optional(),
	ammoAfter: z.number().int().min(0).max(MAX_WEAPON_AMMO).optional(),
	capacity: z.number().int().min(1).max(MAX_WEAPON_AMMO).optional(),
});
export type Coc7eWeaponReloadedPayload = z.infer<
	typeof Coc7eWeaponReloadedPayload
>;

export type Coc7eWeaponCategory = "melee" | "ranged" | "thrown" | "custom";

export interface Coc7eWeaponCapabilities {
	category: Coc7eWeaponCategory;
	allowMelee: boolean;
	allowRanged: boolean;
	allowedFireModes: readonly Coc7eFireMode[];
	defaultFireMode: Coc7eFireMode;
	maxMultiShot: number;
	defaultBurstRounds: number;
	fixedBurstRounds?: number;
	/** 无法明确归类时保留自定义武器裁定空间 */
	isCustomFallback: boolean;
}

const MELEE_RANGE_RE = /^(?:接触|近战|近|短|touch|melee|close|-|—|n\/a)?$/i;

/**
 * 基于真实 CoC 7e 武器数据（skillKey / attacks / range / ammo）推导武器可用的攻防模式与射速上限：
 * - 明确近战武器（格斗技能、无远程射程与弹量）：禁止火器单发/连射/全自动，仅允许近战或投掷；
 * - 明确投掷武器（投掷技能）：仅允许投掷；
 * - 明确火器/远程武器（射击/炮术技能、有弹量或数值射程）：按 attacks 文本严格解析单发、多次射击上限、点射、全自动；
 * - 无法明确判断的自定义武器：保留自定义裁定能力，不误拦。
 */
export function coc7eWeaponCapabilities(
	weapon: {
		skillKey: string;
		attacks?: string;
		range?: string;
		ammo?: number | null;
	} | null,
): Coc7eWeaponCapabilities {
	if (!weapon) {
		return {
			category: "melee",
			allowMelee: true,
			allowRanged: true,
			allowedFireModes: ["thrown"],
			defaultFireMode: "thrown",
			maxMultiShot: 1,
			defaultBurstRounds: 3,
			isCustomFallback: false,
		};
	}

	const skill = weapon.skillKey.normalize("NFKC").trim();
	const attacks = (weapon.attacks ?? "").normalize("NFKC").trim();
	const range = (weapon.range ?? "").normalize("NFKC").trim();
	const hasAmmo = typeof weapon.ammo === "number" && weapon.ammo > 0;
	const hasNumericRange =
		!MELEE_RANGE_RE.test(range) &&
		(/(?:str|力量)\s*\/\s*5/i.test(range) || /\d/.test(range));

	if (skill === "投掷") {
		return {
			category: "thrown",
			allowMelee: false,
			allowRanged: true,
			allowedFireModes: ["thrown"],
			defaultFireMode: "thrown",
			maxMultiShot: 1,
			defaultBurstRounds: 3,
			isCustomFallback: false,
		};
	}

	const isMeleeSkill = skill.startsWith("格斗");
	if (isMeleeSkill && !hasAmmo && !hasNumericRange) {
		return {
			category: "melee",
			allowMelee: true,
			allowRanged: true,
			allowedFireModes: ["thrown"],
			defaultFireMode: "thrown",
			maxMultiShot: 1,
			defaultBurstRounds: 3,
			isCustomFallback: false,
		};
	}

	const isRangedSkill =
		skill.startsWith("射击") || skill === "炮术" || hasAmmo || hasNumericRange ||
		/^(?:一次使用|布置|n\/a)$/i.test(attacks);

	if (!isRangedSkill) {
		return {
			category: "custom",
			allowMelee: true,
			allowRanged: true,
			allowedFireModes: ["single", "multi_shot", "burst", "full_auto", "thrown"],
			defaultFireMode: "single",
			maxMultiShot: 3,
			defaultBurstRounds: 3,
			isCustomFallback: true,
		};
	}

	// 解析火器/远程武器的 attacks 文本（如 "1" / "1/2" / "1(3)" / "1 or 2" / "1(2)or3连射" / "1(2)or全自动" / "全自动"）
	const recognizedAttacks =
		attacks.length > 0 &&
		/^(?:1(?:\/\d+)?|2|1\(\d+\)|1\s*(?:or|或)\s*\d+|(?:1(?:\(\d+\))?\s*(?:or|或)\s*)?(?:\d*\s*连射|点射|全自动|full[\s_-]*auto|burst)|一次使用|布置|n\/a)$/i.test(
			attacks,
		);

	if (!recognizedAttacks) {
		// 自定义远程武器未填写可识别 attacks 文本：保留自定义裁定
		return {
			category: "ranged",
			allowMelee: false,
			allowRanged: true,
			allowedFireModes: ["single", "multi_shot", "burst", "full_auto", "thrown"],
			defaultFireMode: "single",
			maxMultiShot: 3,
			defaultBurstRounds: 3,
			isCustomFallback: true,
		};
	}

	const allowFullAuto = /全自动|full[\s_-]*auto/i.test(attacks);
	const burstMatch = /(\d+)\s*(?:连射|点射|burst)/i.exec(attacks);
	const allowBurst =
		allowFullAuto || /连射|点射|burst/i.test(attacks);
	const defaultBurstRounds = burstMatch
		? Math.max(2, Math.min(3, Number(burstMatch[1]) || 3))
		: 3;

	let maxMultiShot = 1;
	const parenMatch = /1\s*\(\s*(\d+)\s*\)/.exec(attacks);
	const orMatch = /^1\s*(?:or|或)\s*(\d+)$/i.exec(attacks);
	const plainIntMatch = /^(\d+)$/.exec(attacks);
	if (parenMatch) {
		maxMultiShot = Math.max(1, Number(parenMatch[1]) || 1);
	} else if (orMatch) {
		maxMultiShot = Math.max(1, Number(orMatch[1]) || 1);
	} else if (plainIntMatch) {
		maxMultiShot = Math.max(1, Number(plainIntMatch[1]) || 1);
	}
	if (hasAmmo && typeof weapon.ammo === "number") {
		maxMultiShot = Math.min(maxMultiShot, Math.max(1, weapon.ammo));
	}

	maxMultiShot = Math.min(MAX_ATTACK_SHOTS, maxMultiShot);
	const fullAutoOnly = /^(?:全自动|full[\s_-]*auto)$/i.test(attacks);
	const allowSingle = !fullAutoOnly;
	const allowMultiShot = maxMultiShot >= 2;

	const modes: Coc7eFireMode[] = [];
	if (allowSingle) modes.push("single");
	if (allowMultiShot) modes.push("multi_shot");
	if (allowBurst) modes.push("burst");
	if (allowFullAuto) modes.push("full_auto");
	if (modes.length === 0) modes.push("single");

	return {
		category: "ranged",
		allowMelee: isMeleeSkill,
		allowRanged: true,
		allowedFireModes: modes,
		defaultFireMode: modes[0]!,
		maxMultiShot,
		defaultBurstRounds,
		...(burstMatch ? { fixedBurstRounds: defaultBurstRounds } : {}),
		isCustomFallback: false,
	};
}

/** 无单位的射程按米处理。分档射程共享末尾的单位。 */
export function parseCoc7eWeaponRanges(
	rangeText: string,
	attackerStr = 50,
): { bands: number[]; isShotgun: boolean; isThrownStr: boolean } {
	const value = rangeText.normalize("NFKC").replace(/\s/g, "");
	const empty = { bands: [], isShotgun: false, isThrownStr: false };
	const strength = /^(?:str|力量)(?:\/5)?([^\d/]*)$/i.exec(value);
	if (strength) {
		const distance = value.includes("/") ? Math.max(1, Math.floor(attackerStr / 5)) : attackerStr;
		const meters = mapDistance({ distance, units: strength[1] ?? "" }, "m");
		return meters ? { bands: [meters], isShotgun: false, isThrownStr: true } : empty;
	}
	const match = /^(\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?){0,2})([^\d/]*)$/.exec(value);
	if (!match) return empty;
	const bands: number[] = [];
	for (const part of match[1]!.split("/")) {
		const meters = mapDistance({ distance: Number(part), units: match[2] ?? "" }, "m");
		if (!meters || meters <= (bands.at(-1) ?? 0)) return empty;
		bands.push(meters);
	}
	return { bands, isShotgun: bands.length > 1, isThrownStr: false };
}

/** 解析霰弹分档伤害（如 "4d6/2d6/1d6"） */
export function parseCoc7eShotgunDamages(damageText: string): string[] {
	const normalized = damageText.normalize("NFKC").trim();
	if (!normalized.includes("/")) return [normalized || "1d6"];
	const parts = normalized
		.split("/")
		.map((part) => part.trim())
		.filter(Boolean);
	return parts.length > 0 ? parts : ["1d6"];
}

/** CoC 7e 贴身（抵近）射击阈值（米）：约 DEX/5 英尺 ≈ DEX/15 米，最低 1.5 米 */
export function coc7ePointBlankMeters(attackerDex: number): number {
	return Math.max(1.5, Math.floor(attackerDex / 5) * 0.3);
}

/** CoC 7e 全自动每轮点射子弹数：max(3, floor(技能值 / 10)) */
export function coc7eFullAutoVolleySize(skillTargetValue: number): number {
	return Math.max(3, Math.floor(skillTargetValue / 10));
}

/**
 * 评估远程射击的射程档位、检定难度、是否贴身奖励骰与对应伤害表达式（含霰弹分档）。
 */
export function evaluateCoc7eRangedBand(params: {
	distanceMeters?: number | null;
	rangeBandOverride?: Coc7eRangeBand | null;
	weaponRange: string;
	weaponDamage: string;
	fireMode: Coc7eFireMode;
	attackerStr: number;
	attackerDex: number;
}): {
	rangeBand: Coc7eRangeBand;
	difficulty: CheckDifficulty;
	pointBlankBonus: boolean;
	damageExpression: string;
	outOfRange: boolean;
	isShotgun: boolean;
} {
	const { bands, isShotgun } = parseCoc7eWeaponRanges(
		params.weaponRange,
		params.attackerStr,
	);
	const damages = isShotgun ? parseCoc7eShotgunDamages(params.weaponDamage) : [params.weaponDamage];
	const tier0 = damages[0] ?? "1d6";
	const tier1 = damages[1] ?? tier0;
	const tier2 = damages[2] ?? tier1;
	const allowPointBlank = params.fireMode !== "thrown";

	const resolveFromBand = (band: Coc7eRangeBand) => {
		if (band === "out_of_range") {
			return {
				rangeBand: band,
				difficulty: "extreme" as const,
				pointBlankBonus: false,
				damageExpression: tier2,
				outOfRange: true,
				isShotgun,
			};
		}
		if (band === "point_blank") {
			return {
				rangeBand: band,
				difficulty: "regular" as const,
				pointBlankBonus: allowPointBlank,
				damageExpression: tier0,
				outOfRange: false,
				isShotgun,
			};
		}
		if (band === "long") {
			return {
				rangeBand: band,
				difficulty: (isShotgun ? "regular" : "hard") as CheckDifficulty,
				pointBlankBonus: false,
				damageExpression: isShotgun ? tier1 : tier0,
				outOfRange: false,
				isShotgun,
			};
		}
		if (band === "extreme") {
			return {
				rangeBand: band,
				difficulty: (isShotgun ? "regular" : "extreme") as CheckDifficulty,
				pointBlankBonus: false,
				damageExpression: isShotgun ? tier2 : tier0,
				outOfRange: false,
				isShotgun,
			};
		}
		return {
			rangeBand: band,
			difficulty: "regular" as const,
			pointBlankBonus: false,
			damageExpression: tier0,
			outOfRange: false,
			isShotgun,
		};
	};

	if (params.rangeBandOverride && params.rangeBandOverride !== "unspecified") {
		return resolveFromBand(params.rangeBandOverride);
	}

	const distance = params.distanceMeters;
	if (distance === null || distance === undefined || !Number.isFinite(distance)) {
		return resolveFromBand("unspecified");
	}

	const pointBlankLimit = coc7ePointBlankMeters(params.attackerDex);
	if (allowPointBlank && distance <= pointBlankLimit) {
		return resolveFromBand("point_blank");
	}

	if (isShotgun) {
		if (distance <= bands[0]!) return resolveFromBand("normal");
		if (distance <= bands[1]!) return resolveFromBand("long");
		if (bands[2] !== undefined && distance <= bands[2]) return resolveFromBand("extreme");
		return resolveFromBand("out_of_range");
	}

	const baseRange = bands[0];
	if (!baseRange) {
		return resolveFromBand("normal");
	}
	if (distance <= baseRange) return resolveFromBand("normal");
	if (distance <= baseRange * 2) return resolveFromBand("long");
	if (distance <= baseRange * 4) return resolveFromBand("extreme");
	return resolveFromBand("out_of_range");
}

/** 计算远程单次检定命中的弹数与极难/穿刺弹数 */
export function coc7eRangedHitsForRoll(
	fireMode: Coc7eFireMode,
	roundsFired: number,
	outcome: CheckOutcome,
	success: boolean,
	malfunctioned: boolean,
): { hitsCount: number; extremeHits: number } {
	if (malfunctioned || !success) {
		return { hitsCount: 0, extremeHits: 0 };
	}
	const isExtreme = outcome === "extreme_success" || outcome === "critical";
	if (fireMode === "burst" || fireMode === "full_auto") {
		if (isExtreme) {
			return {
				hitsCount: roundsFired,
				extremeHits: Math.floor(roundsFired / 2),
			};
		}
		return {
			hitsCount: Math.max(1, Math.floor(roundsFired / 2)),
			extremeHits: 0,
		};
	}
	return {
		hitsCount: 1,
		extremeHits: isExtreme ? 1 : 0,
	};
}

/** 读取武器在角色团内状态中的当前余弹（未记录时默认为人物卡弹容） */
export function readWeaponAmmo(
	weaponAmmo: Record<string, number> | undefined,
	weaponIndex: number | null,
	capacity: number | null,
): number | null {
	if (weaponIndex === null || capacity === null) return null;
	const stored = weaponAmmo?.[String(weaponIndex)];
	if (typeof stored === "number" && Number.isInteger(stored)) {
		return Math.max(0, Math.min(capacity, stored));
	}
	return capacity;
}
