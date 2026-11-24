import type { TurnTrackerView } from "@cogm/shared";
import { EyeOff } from "lucide-react";
import { UnsupportedRule } from "@/components/shared/unsupported-rule";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";

/** 当前请求者在本团认领的 PC（GM 为空），交给规则操作区决定玩家可用的按钮 */
function useOwnCharacterIds(): string[] {
	const characters = usePlayStore((state) => state.characters);
	const holderKind = usePlayStore((state) => state.viewer.holderKind);
	const holderId = usePlayStore((state) => state.viewer.holderId);
	return characters
		.filter(
			(character) =>
				character.claim?.role === "pc" &&
				character.claim.holderKind === holderKind &&
				character.claim.holderId === holderId,
		)
		.map((character) => character.characterId);
}

function TurnOrderList({
	view,
	isGm,
}: {
	view: TurnTrackerView;
	isGm: boolean;
}) {
	return (
		<ol className="flex flex-col gap-1" aria-label={t("turnTracker.order")}>
			{view.combatants.map((combatant) => (
				<li
					key={combatant.id}
					aria-current={combatant.acting ? "true" : undefined}
					data-hidden={combatant.hidden ? "true" : undefined}
					className={cn(
						"flex min-h-11 items-center gap-2 rounded-lg px-3 py-2",
						combatant.acting
							? "bg-md-primary-container text-md-on-primary-container"
							: "bg-md-surface-container-high text-md-on-surface",
						combatant.hidden && "opacity-60",
					)}
				>
					<span className="w-8 shrink-0 text-label-large-emph tabular-nums">
						{combatant.order ?? "—"}
					</span>
					<span className="min-w-0 flex-1 truncate">{combatant.name}</span>
					{isGm && combatant.hidden ? (
						<EyeOff
							className="size-4 shrink-0"
							aria-label={t("turnTracker.hiddenFromPlayers")}
						/>
					) : null}
					<Badge variant="soft" size="sm">
						{combatant.kind === "pc" ? t("common.pc") : t("common.npc")}
					</Badge>
					{combatant.badges.map((badge) => (
						<Badge key={badge} variant="soft" tone="warning" size="sm">
							{badge}
						</Badge>
					))}
					{combatant.acting ? (
						<Badge variant="soft" tone="accent" size="sm">
							{t("turnTracker.acting")}
						</Badge>
					) : null}
				</li>
			))}
		</ol>
	);
}

/**
 * 通用回合/战斗顺序面板：渲染服务端下发的 TurnTrackerView，操作区由规则的
 * RuleComponent.turnTrackerControls 提供。玩家与 GM 共用，桌面与移动端入口只是容器不同。
 */
function TurnTrackerPanel({ className }: { className?: string }) {
	const view = usePlayStore((state) => state.turnTracker);
	const ruleId = usePlayStore((state) => state.ruleId);
	const characters = usePlayStore((state) => state.characters);
	const isGm = usePlayStore((state) => state.viewer.isGm);
	const ownCharacterIds = useOwnCharacterIds();
	const ruleState = usePlayStore((state) => state.ruleState);
	const rule = getRuleComponent(ruleId);
	const Controls = rule?.turnTrackerControls;
	if (!rule) return <UnsupportedRule ruleId={ruleId} className={className} />;

	return (
		<section
			aria-label={t("turnTracker.title")}
			className={cn("flex flex-col gap-3", className)}
		>
			<div className="flex items-center justify-between gap-2">
				<p className="text-body-small text-md-on-surface-variant">
					{view?.active
						? view.round !== null
							? t("turnTracker.round", { round: view.round })
							: t("turnTracker.running")
						: t("turnTracker.inactive")}
				</p>
			</div>
			{view?.active && view.combatants.length > 0 ? (
				<TurnOrderList view={view} isGm={isGm} />
			) : (
				<p className="text-body-medium text-md-on-surface-variant">
					{t("turnTracker.empty")}
				</p>
			)}
			{Controls ? (
				<Controls
					view={view}
					isGm={isGm}
					characters={characters}
					ownCharacterIds={ownCharacterIds}
					ruleState={ruleState}
				/>
			) : null}
		</section>
	);
}

export { TurnTrackerPanel };
