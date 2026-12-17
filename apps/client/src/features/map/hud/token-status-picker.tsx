import { FilterChip } from "@/components/ui/chip";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { RuleStatusEffect } from "@/rules/types";

/**
 * 状态标记选择：规则提供可选状态（`statusEffects.list()`），点选切换 token 的手动标记。
 * 已由人物状态自动生效的状态显示为按下且不可取消；多选时部分棋子拥有的状态显示虚线提示。
 */
export function TokenStatusPicker({
	effects,
	manualIds,
	partialIds = [],
	stateIds,
	disabled,
	onToggle,
}: {
	effects: readonly RuleStatusEffect[];
	manualIds: readonly string[];
	partialIds?: readonly string[];
	stateIds: readonly string[];
	disabled?: boolean;
	onToggle: (id: string) => void;
}) {
	if (effects.length === 0) {
		return (
			<p className="text-md-on-surface-variant text-body-small">
				{t("map.hud.noStatuses")}
			</p>
		);
	}
	return (
		<div className="flex flex-wrap gap-1.5">
			{effects.filter((effect) => !effect.stateOnly || stateIds.includes(effect.id)).map((effect) => {
				const manual = manualIds.includes(effect.id);
				const partial = !manual && partialIds.includes(effect.id);
				const fromState = stateIds.includes(effect.id);
				const Icon = effect.icon;
				return (
					<FilterChip
						key={effect.id}
						data-partial={partial ? "true" : undefined}
						pressed={manual || fromState}
						disabled={disabled || effect.stateOnly || (fromState && !manual)}
						title={fromState && !manual ? t("map.hud.statusFromState") : undefined}
						onPressedChange={() => onToggle(effect.id)}
						className={cn(
							"h-7 gap-1.5 px-2 text-label-medium",
							partial && "border-dashed border-md-primary/70 text-md-primary",
						)}
					>
						<Icon className="size-3.5" />
						{effect.label}
					</FilterChip>
				);
			})}
		</div>
	);
}
