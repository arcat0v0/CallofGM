import type { RandomSource } from "@/platform/ports";
import type { StateMutationResult } from "@/rules/rule-system";

/** CoC 7e 的理智检定与幸运能力契约：仅由 Coc7eRuleSystem 实现，经 `rule:action` 触发。 */

export interface SanCheckInput {
	characterId: string;
	sanCurrent: number;
	successLoss: string;
	failureLoss: string;
}

export interface SanityCheckCapability<TState> {
	getSanCurrent(state: TState): number;
	evaluateSanCheck(
		input: SanCheckInput,
		random: RandomSource,
	): { loss: number };
	applySanLoss(state: TState, loss: number): StateMutationResult<TState>;
}

export interface LuckSpendResult<TState> {
	state: TState;
	result: { luckSpent?: number; luckAfter?: number };
}

export interface LuckRecoveryResult<TState> {
	state: TState;
	roll: number;
	before: number;
	after: number;
	gain: number;
}

export interface LuckCapability<TState> {
	getLuckCurrent(state: TState): number;
	spendLuckOnCheck(
		state: TState,
		checkResult: unknown,
		points: number,
	): LuckSpendResult<TState>;
	recoverLuck(state: TState, random: RandomSource): LuckRecoveryResult<TState>;
}
