import { describe, expect, test } from "bun:test";
import type { RandomSource } from "@/platform/ports";
import {
	DICE_LIMITS,
	DiceExpressionOutOfRangeError,
	evaluateLossExpression,
	formatExpression,
	formatRollDetail,
	InvalidDiceExpressionError,
	parseDiceExpression,
	rollDice,
} from "@/rules/dice-engine";

/** 确定性随机源：按队列吐出值 */
class FakeRandomSource implements RandomSource {
	private queue: number[];
	constructor(values: number[]) {
		this.queue = [...values];
	}
	random(): number {
		return 0.5;
	}
	randomInt(min: number, max: number): number {
		if (this.queue.length === 0) {
			throw new Error("FakeRandomSource exhausted");
		}
		const value = this.queue.shift()!;
		if (value < min || value > max) {
			throw new Error(
				`FakeRandomSource value ${value} out of range [${min},${max}]`,
			);
		}
		return value;
	}
}

describe("DiceExpressionParser", () => {
	test("解析合法表达式", () => {
		const die = (count: number, faces: number, sign: 1 | -1 = 1) => ({
			count,
			faces,
			sign,
		});
		expect(parseDiceExpression("1d100")).toEqual([die(1, 100)]);
		expect(parseDiceExpression("3d6+2")).toEqual([die(3, 6), { constant: 2 }]);
		expect(parseDiceExpression("2D10-3")).toEqual([
			die(2, 10),
			{ constant: -3 },
		]);
		expect(parseDiceExpression("d6")).toEqual([die(1, 6)]);
		expect(parseDiceExpression(" 4d8 ")).toEqual([die(4, 8)]);
		expect(parseDiceExpression("1d2")).toEqual([die(1, 2)]);
		expect(parseDiceExpression("１ｄ６ ＋ １ｄ２ − １d4＋２")).toEqual([
			die(1, 6),
			die(1, 2),
			die(1, 4, -1),
			{ constant: 2 },
		]);
		const maxDie = die(DICE_LIMITS.maxCount, DICE_LIMITS.maxFaces);
		for (const sign of [1, -1]) {
			const modifier = sign * DICE_LIMITS.maxModifier;
			expect(
				parseDiceExpression(
					`${maxDie.count}d${maxDie.faces}${sign > 0 ? "+" : ""}${modifier}`,
				),
			).toEqual([maxDie, { constant: modifier }]);
		}
		const maxLengthExpr = `1d6+${"0".repeat(DICE_LIMITS.maxExpressionLength - 8)}1000`;
		expect(maxLengthExpr.length).toBe(DICE_LIMITS.maxExpressionLength);
		expect(parseDiceExpression(maxLengthExpr)).toEqual([
			die(1, 6),
			{ constant: 1000 },
		]);
	});

	test("拒绝非法表达式", () => {
		for (const expr of [
			"",
			"   ",
			"abc",
			"1d",
			"d",
			"1d6++3",
			"1d6+2oops",
			"1d6*2",
			"1 d 6",
			"-3d6",
		]) {
			expect(() => parseDiceExpression(expr)).toThrow(
				InvalidDiceExpressionError,
			);
		}
	});

	test("拒绝超限表达式", () => {
		for (const expr of [
			"0d6",
			"30d6+21d2",
			"1d6+9999-2",
			"1d0",
			"1d1",
			`${DICE_LIMITS.maxCount + 1}d6`,
			`1d${DICE_LIMITS.maxFaces + 1}`,
			`1d6+${DICE_LIMITS.maxModifier + 1}`,
			`1d6-${DICE_LIMITS.maxModifier + 1}`,
			"1".repeat(DICE_LIMITS.maxExpressionLength + 1),
			`1d6+${"0".repeat(DICE_LIMITS.maxExpressionLength - 3)}1`,
		]) {
			let caught: unknown;
			try {
				parseDiceExpression(expr);
			} catch (err) {
				caught = err;
			}
			expect(caught).toBeInstanceOf(DiceExpressionOutOfRangeError);
			expect(caught).not.toBeInstanceOf(InvalidDiceExpressionError);
			expect((caught as DiceExpressionOutOfRangeError).code).toBe(
				"DICE_EXPRESSION_OUT_OF_RANGE",
			);
		}
	});

	test("掷骰合计", () => {
		const random = new FakeRandomSource([4, 2, 5]);
		const term = parseDiceExpression("3d6+2");
		const outcome = rollDice(term, random);
		expect(outcome.rolls).toEqual([4, 2, 5]);
		expect(outcome.total).toBe(13);
		expect(formatExpression(term)).toBe("3d6+2");
		expect(formatRollDetail(term, outcome)).toBe("3d6=[4,2,5]+2");
	});

	test("不同面数的骰子按各自骰组结算", () => {
		const terms = parseDiceExpression("1d6+1d2-1d4+2");
		const result = rollDice(terms, new FakeRandomSource([5, 2, 3]));
		expect(result).toEqual({
			groups: [
				{ faces: 6, sign: 1, rolls: [5] },
				{ faces: 2, sign: 1, rolls: [2] },
				{ faces: 4, sign: -1, rolls: [3] },
			],
			rolls: [5, 2, 3],
			total: 6,
		});
		expect(formatRollDetail(terms, result)).toBe("1d6=[5]+1d2=[2]-1d4=[3]+2");
	});

	test("损失表达式：固定整数与骰点", () => {
		expect(evaluateLossExpression("0", new FakeRandomSource([]))).toBe(0);
		expect(evaluateLossExpression("3", new FakeRandomSource([]))).toBe(3);
		expect(evaluateLossExpression("1d6", new FakeRandomSource([5]))).toBe(5);
		expect(evaluateLossExpression("2d6+1", new FakeRandomSource([3, 4]))).toBe(
			8,
		);
	});
});
