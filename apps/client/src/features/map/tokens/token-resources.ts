/**
 * token 上的资源条与状态图标（纯函数）：数据来自规则组件的 `tokenBars` / `statusEffects`，
 * 通用代码只调用这两个钩子，不认识任何具体规则的字段。
 */
import type {
	RuleComponent,
	RuleStatusEffect,
	RuleTokenBarField,
} from "@/rules/types";
import { barRatio } from "./token-display";

export type TokenRule = Pick<RuleComponent, "tokenBars" | "statusEffects">;

/** 渲染器所需的人物信息（来自团内人物快照；模组编辑器没有人物，传 null） */
export interface TokenCharacterInfo {
	ruleId: string;
	/** 按可见性裁剪后的状态：完整状态优先，其次公开状态；看不到则为 null */
	state: unknown;
}

export interface ResolvedBar extends RuleTokenBarField {
	current: number;
	max: number;
	ratio: number;
}

export function resolveTokenBars(
	rule: TokenRule | null,
	state: unknown,
	keys: readonly string[],
): ResolvedBar[] {
	const bars = rule?.tokenBars;
	if (!bars || state === null || state === undefined) {
		return [];
	}
	const fields = new Map(bars.fields().map((field) => [field.key, field]));
	const resolved: ResolvedBar[] = [];
	for (const key of keys) {
		const field = fields.get(key);
		const value = field ? bars.read(state, key) : null;
		if (field && value) {
			resolved.push({
				...field,
				current: value.current,
				max: value.max,
				ratio: barRatio(value.current, value.max),
			});
		}
	}
	return resolved;
}

export interface ResolvedStatus extends RuleStatusEffect {
	/** 来自手动标记还是人物状态 */
	source: "manual" | "state";
}

/** 手动标记（token.statusIds）与人物状态已生效的状态合并，去重，规则不认识的 id 忽略 */
export function resolveTokenStatuses(
	rule: TokenRule | null,
	state: unknown,
	manualIds: readonly string[],
): ResolvedStatus[] {
	const effects = rule?.statusEffects;
	if (!effects) {
		return [];
	}
	const catalog = new Map(effects.list().map((effect) => [effect.id, effect]));
	const active =
		state === null || state === undefined ? [] : effects.activeIds(state);
	const resolved = new Map<string, ResolvedStatus>();
	for (const id of manualIds) {
		const effect = catalog.get(id);
		if (effect) {
			resolved.set(id, { ...effect, source: "manual" });
		}
	}
	for (const id of active) {
		const effect = catalog.get(id);
		if (effect && !resolved.has(id)) {
			resolved.set(id, { ...effect, source: "state" });
		}
	}
	if (state != null) {
		for (const effect of effects.stateEffects?.(state) ?? []) {
			if (!resolved.has(effect.id)) resolved.set(effect.id, { ...effect, source: "state" });
		}
	}
	return [...resolved.values()];
}
