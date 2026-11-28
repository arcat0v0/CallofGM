const FULL_SLOTS = [
	[2],
	[3],
	[4, 2],
	[4, 3],
	[4, 3, 2],
	[4, 3, 3],
	[4, 3, 3, 1],
	[4, 3, 3, 2],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 2],
	[4, 3, 3, 3, 2, 1],
	[4, 3, 3, 3, 2, 1],
	[4, 3, 3, 3, 2, 1, 1],
	[4, 3, 3, 3, 2, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 2, 1, 1, 1, 1],
	[4, 3, 3, 3, 3, 1, 1, 1, 1],
	[4, 3, 3, 3, 3, 2, 1, 1, 1],
	[4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const HALF_SLOTS = [
	[],
	[2],
	[3],
	[3],
	[4, 2],
	[4, 2],
	[4, 3],
	[4, 3],
	[4, 3, 2],
	[4, 3, 2],
	[4, 3, 3],
	[4, 3, 3],
	[4, 3, 3, 1],
	[4, 3, 3, 1],
	[4, 3, 3, 2],
	[4, 3, 3, 2],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 1],
	[4, 3, 3, 3, 2],
	[4, 3, 3, 3, 2],
];

export function spellSlotsForLevel(
	casting: "full" | "half" | "pact" | "third" | "artificer" | undefined,
	level: number,
): readonly number[] {
	if (casting === "full") return FULL_SLOTS[level - 1] ?? [];
	if (casting === "half") return HALF_SLOTS[level - 1] ?? [];
	if (casting === "third" && level >= 3)
		return FULL_SLOTS[Math.floor(level / 3) - 1] ?? [];
	if (casting === "artificer")
		return FULL_SLOTS[Math.ceil(level / 2) - 1] ?? [];
	if (casting === "pact" && level >= 1) {
		const slots = Array<number>(Math.min(5, Math.ceil(level / 2))).fill(0);
		slots[slots.length - 1] =
			level === 1 ? 1 : level < 11 ? 2 : level < 17 ? 3 : 4;
		return slots;
	}
	return [];
}
