import { expect, test } from "bun:test";
import { dnd5r } from "../src";

const make = (
	changes: dnd5r.EffectChange[],
	duration?: dnd5r.RuntimeEffect["duration"],
) =>
	dnd5r.RuntimeEffect.parse({
		id: "test",
		name: "Test",
		changes,
		duration,
		originActorId: "caster",
		startedAt: 1000,
		startTurn: 0,
		startRound: 2,
		startTick: 4,
	});

test("effects run custom, multiply, add, downgrade, upgrade, override and respect priority", () => {
	const changes = [
		{ key: "speed", mode: "override", value: 22, priority: 51 },
		{ key: "speed", mode: "upgrade", value: 14 },
		{ key: "speed", mode: "downgrade", value: 12 },
		{ key: "speed", mode: "add", value: 6 },
		{ key: "speed", mode: "multiply", value: 2 },
		{ key: "speed", mode: "custom", value: 4 },
		{ key: "speed", mode: "override", value: 18, priority: 50 },
	] satisfies dnd5r.EffectChange[];
	const expected = [4, 8, 14, 12, 14, 18, 22];
	const stages = [5, 4, 3, 2, 1, 6, 0];
	for (let i = 0; i < stages.length; i++) {
		const subset = stages
			.slice(0, i + 1)
			.reverse()
			.map((index) => changes[index]!);
		expect(dnd5r.effectValues([make(subset)]).number("speed", 99)).toBe(
			expected[i]!,
		);
	}
	expect(
		dnd5r.EffectChange.safeParse({ key: "__proto__", mode: "add", value: 1 })
			.success,
	).toBe(false);
	expect(
		dnd5r.EffectChange.safeParse({ key: "speed", mode: "custom", value: "1d6" })
			.success,
	).toBe(false);
});

test("effects expire at time, round, turn, and special boundaries", () => {
	for (const [duration, boundary] of [
		[{ seconds: 2 }, { now: 3000 }],
		[{ rounds: 2 }, { now: 1000, round: 4 }],
		[{ turns: 2 }, { now: 1000, tick: 6 }],
		...(
			["shortRest", "longRest", "combatEnd", "concentrationEnd"] as const
		).map(
			(special) => [{ special: [special] }, { now: 1000, special }] as const,
		),
		...(
			[
				"startOfSourceTurn",
				"endOfSourceTurn",
				"startOfTargetTurn",
				"endOfTargetTurn",
			] as const
		).map(
			(special) =>
				[
					{ special: [special] },
					{
						now: 1000,
						phase: special.startsWith("start")
							? ("start" as const)
							: ("end" as const),
						actorId: special.includes("Source") ? "caster" : "target",
					},
				] as const,
		),
	] as const) {
		const effect = make([], dnd5r.EffectDuration.parse(duration));
		expect(
			dnd5r.effectExpired(effect, "target", {
				now: 1001,
				tick: 5,
				round: 3,
				actorId: "other",
				phase: "start",
			}),
		).toBe(false);
		expect(dnd5r.effectExpired(effect, "target", boundary)).toBe(true);
	}
});

test("exhaustion, restrained, poisoned, and stat changes affect a derived character", () => {
	const sheet = dnd5r.createBlankSheet();
	const effect = make([
		{ key: "abilities.str", mode: "add", value: 2 },
		{ key: "resistances.fire", mode: "override", value: true },
	]);
	for (let exhaustion = 0; exhaustion <= 6; exhaustion++) {
		expect(
			dnd5r.deriveCharacter(sheet, dnd5r.emptyCatalog, {
				conditions: [],
				exhaustion,
				effects: [effect],
			}),
		).toMatchObject({
			abilities: { str: 19 },
			speed: 30 - 5 * exhaustion,
			exhaustionPenalty: -2 * exhaustion,
			actionBlocked: exhaustion === 6,
			resistances: ["fire"],
		});
	}
	const result = dnd5r.deriveCharacter(sheet, dnd5r.emptyCatalog, {
		exhaustion: 0,
		conditions: ["restrained", "poisoned"],
		effects: [effect],
	});
	expect(result.speed).toBe(0);
	expect(result.rollFlags.attack.disadvantage).toBe(true);
	expect(result.rollFlags.check.disadvantage).toBe(true);
});
