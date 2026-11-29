import { FlipHorizontal2 } from "lucide-react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { useGmStage } from "./gm-stage-context";
import {
	GmStageLayerActions,
	GmStageReset,
	GmStageSliders,
	stageActionClass,
} from "./gm-stage-context-pill";
import {
	GmStageCharacterThumb,
	GmStageComposerContent,
} from "./gm-stage-window";

function MobileFineTune() {
	const stage = useGmStage();
	const { selectedItem: item, selectedCharacter: actor, canEditStage } = stage;
	if (!item || !actor || !canEditStage) {
		return (
			<p className="text-md-on-surface-variant py-2 text-label-medium">
				{t(
					stage.ended
						? "gm.stageStudio.statusEnded"
						: stage.peekLive
							? "gm.stageStudio.peekReadOnly"
							: "gm.stageStudio.selectedEmpty",
				)}
			</p>
		);
	}
	const expression =
		stage.displayExpressions[item.characterId] ??
		actor.currentExpressionKey ??
		(
			actor.portraits.find((portrait) => portrait.isDefault) ??
			actor.portraits[0]
		)?.expressionKey;
	const touchAction = cn(
		stageActionClass,
		"h-9 min-w-9 rounded-lg bg-md-surface-container-high",
	);
	return (
		<div className="grid gap-2">
			<div className="flex min-w-0 items-center gap-2">
				<GmStageCharacterThumb character={actor} />
				<strong className="text-md-on-surface truncate text-title-small-emph">
					{actor.name}
				</strong>
				<span className="text-md-on-surface-variant shrink-0 text-label-medium">
					{t(actor.kind === "pc" ? "common.pc" : "common.npc")}
				</span>
			</div>
			{actor.portraits.length > 1 ? (
				<div
					role="group"
					aria-label={t("gm.stageStudio.previewExpression")}
					className="flex flex-wrap gap-1"
				>
					{actor.portraits.map((portrait) => (
						<button
							key={portrait.expressionKey}
							type="button"
							aria-pressed={portrait.expressionKey === expression}
							className={cn(
								stageActionClass,
								"h-9 border border-md-outline-variant/55",
								portrait.expressionKey === expression &&
									"border-md-primary/60 bg-md-primary-container text-md-on-primary-container",
							)}
							onClick={() =>
								stage.handleChangeExpression(
									item.characterId,
									portrait.expressionKey,
								)
							}
						>
							{portrait.label || portrait.expressionKey}
						</button>
					))}
				</div>
			) : null}
			<div className="flex flex-wrap items-center gap-1.5">
				<button
					type="button"
					aria-pressed={item.flipX}
					className={touchAction}
					onClick={() => stage.updateSelectedItem({ flipX: !item.flipX })}
				>
					<FlipHorizontal2 className="size-4" aria-hidden="true" />
					{t("gm.stageStudio.flipShort")}
				</button>
				<GmStageLayerActions mobile />
				<GmStageReset mobile />
				<button
					type="button"
					className={cn(touchAction, "text-danger ml-auto hover:text-danger")}
					onClick={() => stage.toggleCharacterOnStage(item.characterId)}
				>
					{t("gm.stageStudio.takeOffStageShort")}
				</button>
			</div>
			<div className="border-md-outline-variant/50 border-t pt-1">
				<GmStageSliders />
			</div>
		</div>
	);
}

export function GmStageMobileSheet() {
	return (
		<section
			data-gm-stage-mobile-sheet=""
			aria-label={t("gm.stageStudio.title")}
			className="bg-md-surface-container-low border-md-outline-variant/50 flex max-h-[max(336px,calc(100dvh-440px))] min-h-28 flex-col overflow-hidden rounded-lg-inc border lg:hidden"
		>
			<GmStageComposerContent fineTune={<MobileFineTune />} />
		</section>
	);
}
