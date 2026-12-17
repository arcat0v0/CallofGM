import { coc7eComponent } from "./coc7e/component";
import { daggerheartComponent } from "./daggerheart/component";
import { dnd5rComponent } from "./dnd5r/component";
import { dnd5eComponent } from "./dnd5e/component";
import type { RuleComponent } from "./types";

let components: Map<string, RuleComponent> | undefined;

// 规则卡片可依赖团内 store，而 store 也要查询规则。首次查询时再读取组件导出。
function registry() {
	return (components ??= new Map<string, RuleComponent>([
		[coc7eComponent.metadata.id, coc7eComponent],
		[dnd5rComponent.metadata.id, dnd5rComponent],
		[daggerheartComponent.metadata.id, daggerheartComponent],
		[dnd5eComponent.metadata.id, dnd5eComponent],
	]));
}

/**
 * 按 ruleId 取客户端规则实现。未知或缺失的规则返回 null，由调用方显示「不支持的规则」占位，
 * 不再静默回退到任何具体规则。
 */
export function getRuleComponent(
	ruleId: string | null | undefined,
): RuleComponent | null {
	return ruleId ? (registry().get(ruleId) ?? null) : null;
}

export function registerRuleComponent(component: RuleComponent): void {
	registry().set(component.metadata.id, component);
}

export function listRuleComponents(): RuleComponent[] {
	return [...registry().values()];
}
