const metersPerUnit = new Map<string, number>();
function defineUnit(factor: number, names: string[]) {
	for (const name of names) metersPerUnit.set(name, factor);
}

defineUnit(1, ["m", "meter", "meters", "metre", "metres", "米"]);
defineUnit(0.3048, ["ft", "foot", "feet", "'", "尺", "英尺"]);
defineUnit(0.9144, ["yd", "yard", "yards", "码"]);
defineUnit(1000, ["km", "kilometer", "kilometers", "kilometre", "kilometres", "公里", "千米"]);
defineUnit(1609.344, ["mi", "mile", "miles", "英里"]);

/** A blank unit uses the rule's default. Custom units need a manual distance. */
export function mapDistance(
	relation: { distance: number; units: string } | undefined,
	unit: "m" | "ft",
): number | undefined {
	if (!relation || !Number.isFinite(relation.distance) || relation.distance < 0) return undefined;
	const source = relation.units.trim().toLowerCase().replace(/\.$/, "");
	const factor = metersPerUnit.get(source || unit);
	if (factor === undefined) return undefined;
	const converted = relation.distance * (factor / metersPerUnit.get(unit)!);
	return Math.round(converted * 100) / 100;
}
