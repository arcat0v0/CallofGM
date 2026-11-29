import { dnd5r } from "@cogm/shared";

export function concentrationDC(damage: number): number {
	return Math.min(30, Math.max(10, Math.floor(damage / 2)));
}

export function concentrationDuration(
	duration: NonNullable<dnd5r.ActivityChoice["activity"]["duration"]>,
): dnd5r.EffectDuration | undefined {
	const { unit, value, expiry } = duration;
	if (unit === "turn") return { turns: value, special: expiry };
	if (unit === "round") return { rounds: value, special: expiry };
	const secondsPerUnit = {
		second: 1,
		minute: 60,
		hour: 3600,
		day: 86400,
		week: 604800,
		month: 2592000,
		year: 31536000,
	};
	const scale = Object.hasOwn(secondsPerUnit, unit)
		? secondsPerUnit[unit as keyof typeof secondsPerUnit]
		: undefined;
	return scale && value ? { seconds: scale * value, special: expiry }
		: expiry ? { special: expiry } : undefined;
}
