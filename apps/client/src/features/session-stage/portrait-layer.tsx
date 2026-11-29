import type { StageComposition } from "@cogm/shared";
import type { CSSProperties, PointerEvent, ReactNode } from "react";
import { t } from "@/i18n";
import { mediaUrl } from "@/lib/api";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
import { CANONICAL_PORTRAIT_BOTTOM_PCT } from "./canonical-stage";
import { resolveStagePlacements } from "./portrait-layout";
import { latestStageDialogue } from "./stage-dialogue";

export type StageResizeCorner = "nw" | "ne" | "sw" | "se";

export interface PortraitLayerInteractiveProps {
	selectedId: string | null;
	draggingId: string | null;
	onSelect: (characterId: string) => void;
	onPointerDownMove: (
		characterId: string,
		event: PointerEvent<HTMLElement>,
	) => void;
	onPointerDownScale: (
		characterId: string,
		corner: StageResizeCorner,
		event: PointerEvent<HTMLElement>,
	) => void;
}

function Bar({
	label,
	current,
	max,
	barClassName,
	compact = false,
}: {
	label: string;
	current: number;
	max: number;
	barClassName: string;
	compact?: boolean;
}) {
	const ratio = max > 0 ? Math.max(0, Math.min(100, (current / max) * 100)) : 0;
	return (
		<div className={cn("flex flex-col", compact ? "gap-px" : "gap-0.5")}>
			<div className="text-md-on-surface/95 flex items-baseline justify-between gap-1.5 text-label-small">
				<span>{label}</span>
				<span className="tabular-nums">
					{current}/{max}
				</span>
			</div>
			<div className="bg-md-scrim/40 h-[3px] overflow-hidden rounded-full">
				<div
					className={cn("h-full rounded-full", barClassName)}
					style={{ width: `${ratio}%` }}
				/>
			</div>
		</div>
	);
}

const RESIZE_CORNERS: ReadonlyArray<{
	corner: StageResizeCorner;
	className: string;
}> = [
	{
		corner: "nw",
		className: "-top-1.5 -left-1.5 cursor-nwse-resize",
	},
	{
		corner: "ne",
		className: "-top-1.5 -right-1.5 cursor-nesw-resize",
	},
	{
		corner: "sw",
		className: "-bottom-1.5 -left-1.5 cursor-nesw-resize",
	},
	{
		corner: "se",
		className: "-bottom-1.5 -right-1.5 cursor-nwse-resize",
	},
];

function PortraitLayer({
	className,
	compact = false,
	variant = "play",
	showNameplate = true,
	audience = "player",
	compositionOverride,
	expressionOverrides,
	latestSpeakerOverride,
	disableTransitions = false,
	interactive,
	showPortraitlessPlaceholders = Boolean(interactive),
	compactFootline = false,
	publicNpcStateOnly = false,
	children,
}: {
	className?: string;
	compact?: boolean;
	variant?: "play" | "gm";
	showNameplate?: boolean;
	audience?: "player";
	compositionOverride?: StageComposition | null;
	expressionOverrides?: Record<string, string>;
	latestSpeakerOverride?: string | null;
	disableTransitions?: boolean;
	interactive?: PortraitLayerInteractiveProps;
	showPortraitlessPlaceholders?: boolean;
	compactFootline?: boolean;
	publicNpcStateOnly?: boolean;
	children?: ReactNode;
}) {
	const characters = usePlayStore((state) => state.characters);
	const layout = usePlayStore((state) => state.portraitLayout);
	const scale = usePlayStore((state) => state.portraitScale);
	const storeComposition = usePlayStore((state) => state.stageComposition);
	const storeLatestSpeaker = usePlayStore(
		(state) => latestStageDialogue(state.messages)?.speakerName ?? null,
	);

	const composition =
		compositionOverride !== undefined ? compositionOverride : storeComposition;
	const latestSpeaker =
		latestSpeakerOverride !== undefined
			? latestSpeakerOverride
			: storeLatestSpeaker;

	const placements = resolveStagePlacements(
		characters,
		composition,
		layout,
		scale,
	);

	const emphasizeSpeakerEnabled = composition?.emphasizeSpeaker ?? true;
	const emphasizeSpeaker =
		emphasizeSpeakerEnabled &&
		placements.length > 1 &&
		latestSpeaker !== null &&
		placements.some((placement) => placement.character.name === latestSpeaker);

	const baseHeightCqh = 68;
	const spatialEase =
		variant === "gm"
			? "ease-standard-default-spatial"
			: "ease-expressive-default-spatial";

	const layerStyle: CSSProperties = {
		containerType: "size",
		bottom: `${CANONICAL_PORTRAIT_BOTTOM_PCT}%`,
	};

	return (
		<div
			data-stage-portrait-layer=""
			style={layerStyle}
			className={cn("pointer-events-none absolute inset-x-0 top-0", className)}
		>
			{placements.map((placement) => {
				const { character } = placement;
				const portraits = character.portraits ?? [];
				const activeExpressionKey =
					expressionOverrides?.[character.characterId] ??
					character.currentExpressionKey;
				const current =
					portraits.find(
						(item) => item.expressionKey === activeExpressionKey,
					) ??
					portraits.find((item) => item.isDefault) ??
					portraits[0];
				const portraitUrl = mediaUrl(current?.portraitAssetId);
				if (!portraitUrl && !showPortraitlessPlaceholders) return null;

				const ruleComponent = getRuleComponent(character.ruleId);
				const stateSource =
					audience === "player" &&
					character.kind === "npc" &&
					(character.publicState !== undefined || publicNpcStateOnly)
						? (character.publicState ?? null)
						: character.state;
				const bars = ruleComponent?.stateBars(stateSource) ?? [];
				const statusLabels = stateSource
					? (ruleComponent?.statusLabelsOfState(stateSource) ?? [])
					: [];
				const speaking = !emphasizeSpeaker || character.name === latestSpeaker;
				const isSelected = interactive?.selectedId === character.characterId;
				const dimmed = !speaking && !isSelected;
				const isDragging = interactive?.draggingId === character.characterId;
				const noTransition = disableTransitions || isDragging;
				const imgHeightCqh =
					Math.round(baseHeightCqh * placement.scale * 10) / 10;
				const maxWidthCqw = Math.min(68, Math.round(48 * placement.scale));
				return (
					<div
						key={character.characterId}
						data-stage-character={character.characterId}
						data-selected={isSelected ? "true" : undefined}
						className={cn(
							"absolute flex -translate-x-1/2 flex-col items-center",
							!noTransition &&
								cn(
									"animate-in fade-in duration-500 transition-[left,bottom,opacity,transform]",
									spatialEase,
								),
							dimmed && "scale-[0.97]",
							interactive &&
								"pointer-events-auto cursor-grab touch-pan-y active:cursor-grabbing lg:touch-none",
							isSelected && "touch-none",
						)}
						style={{
							left: `${placement.x}%`,
							bottom: `${placement.y}%`,
							zIndex: placement.zIndex,
						}}
						onPointerDown={
							interactive
								? (event) => {
										if (event.button !== 0) return;
										interactive.onSelect(character.characterId);
										interactive.onPointerDownMove(character.characterId, event);
									}
								: undefined
						}
					>
						<div
							data-stage-selection-bounds=""
							className={cn(
								"relative flex items-end justify-center",
								interactive && [
									compact ? "rounded-sm" : "rounded-md",
									"transition-[box-shadow] duration-standard-fast-effects ease-standard-fast-effects",
									!isSelected && "hover:ring-md-primary/45 hover:ring-1",
								],
								isSelected && "ring-md-primary/90 ring-1",
							)}
						>
							{portraitUrl ? (
								<img
									src={portraitUrl}
									alt={character.name}
									draggable={false}
									style={{
										height: `${imgHeightCqh}cqh`,
										maxWidth: `${maxWidthCqw}cqw`,
									}}
									className={cn(
										"drop-shadow-stage-portrait w-auto object-contain object-bottom select-none [mask-image:linear-gradient(to_bottom,var(--color-md-scrim)_88%,transparent)]",
										!noTransition &&
											cn(
												"transition-[height,transform,filter] duration-500",
												spatialEase,
											),
										placement.flipX && "-scale-x-100",
										dimmed && [
											"saturate-75",
											variant === "gm" ? "brightness-70" : "brightness-55",
										],
									)}
								/>
							) : (
								<span
									title={character.name}
									className="stage-glass text-md-on-surface flex min-h-9 max-w-[min(45cqw,12rem)] items-center rounded-xl px-3 text-label-medium-emph select-none"
								>
									<span className="truncate">{character.name}</span>
								</span>
							)}

							{showNameplate && portraitUrl ? (
								<div
									data-stage-nameplate=""
									style={
										placement.y
											? { bottom: `calc(var(--spacing) - ${placement.y}cqh)` }
											: undefined
									}
									className={cn(
										"pointer-events-none absolute bottom-1 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center",
										compact ? "gap-0.5" : "gap-1.5",
									)}
								>
									{compactFootline ? (
										<span className="stage-glass text-md-on-surface block max-w-25 truncate rounded-full px-1.5 py-0.5 text-label-small-emph">
											{character.name}
										</span>
									) : (
										<div
											className={cn(
												"stage-glass shadow-card bg-md-surface-container-lowest/85 flex flex-col items-center rounded-xl",
												compact
													? "min-w-20 max-w-28 gap-0.5 px-2 py-1"
													: "min-w-20 max-w-40 gap-1 px-2.5 py-1.5",
											)}
										>
											<span
												className={cn(
													"text-md-on-surface block max-w-full truncate text-center",
													compact
														? "text-label-small-emph"
														: "text-label-medium-emph",
												)}
											>
												{character.name}
											</span>
											{bars.length > 0 || statusLabels.length > 0 ? (
												<div
													className={cn(
														"flex flex-col",
														compact ? "w-20 gap-0.5" : "w-32 gap-1",
													)}
												>
													{bars.map((bar) => (
														<Bar
															key={bar.key}
															label={bar.label}
															current={bar.current}
															max={bar.max}
															barClassName={bar.barClassName}
															compact={compact}
														/>
													))}
													{statusLabels.length > 0 ? (
														<div className="text-warning truncate text-center text-label-small">
															{statusLabels.join(" ")}
														</div>
													) : null}
												</div>
											) : character.kind === "npc" ? (
												<div className="text-md-on-surface/70 text-center text-label-small">
													{t("common.npc")}
												</div>
											) : null}
										</div>
									)}
								</div>
							) : null}

							{interactive && isSelected && portraitUrl ? (
								<>
									{RESIZE_CORNERS.map(({ corner, className: cornerClass }) => (
										<button
											key={corner}
											type="button"
											aria-label={t("gm.stageStudio.resizeAria", {
												name: character.name,
											})}
											data-resize-handle={corner}
											onPointerDown={(event) => {
												event.stopPropagation();
												interactive.onPointerDownScale(
													character.characterId,
													corner,
													event,
												);
											}}
											className={cn(
												"bg-md-surface border-md-primary absolute z-20 touch-none rounded-full border-[1.5px] after:absolute",
												compact ? "size-2 after:-inset-2" : "size-2.5 after:-inset-1.5",
												cornerClass,
											)}
										/>
									))}
								</>
							) : null}
						</div>
					</div>
				);
			})}
			{children}
		</div>
	);
}

export { PortraitLayer };
