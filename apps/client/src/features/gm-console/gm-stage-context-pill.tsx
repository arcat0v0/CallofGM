import {
	ArrowDownToLine,
	ArrowUpToLine,
	BringToFront,
	FlipHorizontal2,
	RotateCcw,
	SendToBack,
	SlidersHorizontal,
} from "lucide-react";
import {
	type CSSProperties,
	type RefObject,
	useLayoutEffect,
	useRef,
} from "react";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import {
	STAGE_SCALE_MAX,
	STAGE_SCALE_MIN,
	STAGE_X_MAX,
	STAGE_X_MIN,
	STAGE_Y_MAX,
	STAGE_Y_MIN,
} from "@/features/session-stage/portrait-layout";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
	clampNumber,
	readDynamicTopSafe,
	useOptionalGmFloating,
} from "./gm-floating-layout";
import { useGmStage } from "./gm-stage-context";

export const stageActionClass =
	"inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-label-medium text-md-on-surface-variant outline-none transition-colors duration-standard-fast-effects ease-standard-fast-effects hover:bg-md-on-surface/10 hover:text-md-on-surface focus-visible:ring-2 focus-visible:ring-focus-ring disabled:pointer-events-none disabled:opacity-45";
export const stageSelectedClass =
	"bg-md-secondary-container text-md-on-secondary-container hover:bg-md-secondary-container/90 hover:text-md-on-secondary-container";
export const stagePublishClass =
	"border border-md-primary/65 bg-md-primary-container text-md-on-primary-container hover:bg-md-primary-container/90 hover:text-md-on-primary-container";

const LAYER_ACTIONS = [
	{ id: "back", key: "layerBack", Icon: ArrowDownToLine },
	{ id: "backward", key: "layerBackward", Icon: SendToBack },
	{ id: "forward", key: "layerForward", Icon: BringToFront },
	{ id: "front", key: "layerFront", Icon: ArrowUpToLine },
] as const;

export function GmStageDivider() {
	return (
		<span
			aria-hidden="true"
			className="bg-md-outline-variant/60 mx-0.5 h-4 w-px shrink-0"
		/>
	);
}

export function GmStageSliders() {
	const {
		selectedItem,
		selectedCharacter,
		canEditStage,
		draftComposition,
		updateSelectedItem,
		handleCommitComposition,
	} = useGmStage();
	if (!selectedItem) return null;
	const axes = [
		{
			id: "x",
			label: t("gm.stageStudio.axisXShort"),
			min: STAGE_X_MIN,
			max: STAGE_X_MAX,
			value: selectedItem.x,
		},
		{
			id: "y",
			label: t("gm.stageStudio.axisYShort"),
			min: STAGE_Y_MIN,
			max: STAGE_Y_MAX,
			value: selectedItem.y,
		},
		{
			id: "scale",
			label: t("gm.stageStudio.scaleShort"),
			min: STAGE_SCALE_MIN * 100,
			max: STAGE_SCALE_MAX * 100,
			value: Math.round(selectedItem.scale * 100),
		},
	] as const;
	return (
		<div className="grid gap-0.5">
			{axes
				.filter(
					(axis) => axis.id !== "scale" || selectedCharacter?.portraits.length,
				)
				.map(({ id, label, min, max, value }) => {
					const bipolar = id === "y";
					const percent = t("gm.stageStudio.percent", { value });
					const style = bipolar
						? ({
								"--gm-slider-origin": `${(-min / (max - min)) * 100}%`,
								"--gm-slider-value": `${((value - min) / (max - min)) * 100}%`,
							} as CSSProperties)
						: undefined;
					return (
						<div
							key={id}
							className="grid grid-cols-[auto_minmax(0,1fr)_5ch] items-center gap-2 text-label-medium"
						>
							<span className="min-w-7 text-md-on-surface-variant">
								{label}
							</span>
							<div className="min-w-0">
								<Slider
									size="sm"
									min={min}
									max={max}
									value={[value]}
									disabled={!canEditStage}
									style={style}
									data-gm-bipolar={bipolar || undefined}
									aria-label={label}
									aria-valuetext={percent}
									onValueChange={([next]) => {
										if (next !== undefined)
											updateSelectedItem(
												{ [id]: id === "scale" ? next / 100 : next },
												false,
											);
									}}
									onValueCommit={([next]) => {
										if (next === undefined) return;
										handleCommitComposition({
											...draftComposition,
											items: draftComposition.items.map((item) =>
												item.characterId === selectedItem.characterId
													? {
															...item,
															[id]: id === "scale" ? next / 100 : next,
														}
													: item,
											),
										});
									}}
								/>
							</div>
							<output className="text-right text-md-on-surface-variant tabular-nums">
								{percent}
							</output>
						</div>
					);
				})}
		</div>
	);
}

export function GmStageLayerActions({
	all = false,
	mobile = false,
}: {
	all?: boolean;
	mobile?: boolean;
}) {
	const { selectedItem, draftComposition, reorderLayer } = useGmStage();
	if (!selectedItem) return null;
	return (
		<div
			role="group"
			aria-label={t("gm.stageStudio.layerOrder")}
			className={cn("flex items-center", mobile && "gap-1")}
		>
			{(all ? LAYER_ACTIONS : LAYER_ACTIONS.slice(1, 3)).map(
				({ id, key, Icon }) => {
					const label = t(`gm.stageStudio.${key}`);
					const direction = id === "front" || id === "forward" ? 1 : -1;
					const enabled = draftComposition.items.some(
						(item) => (item.zIndex - selectedItem.zIndex) * direction > 0,
					);
					return (
						<button
							key={id}
							type="button"
							aria-label={label}
							title={label}
							disabled={!enabled}
							className={cn(
								stageActionClass,
								"size-8 px-0",
								mobile && "size-9 rounded-lg bg-md-surface-container-high",
							)}
							onClick={() => reorderLayer(id)}
						>
							<Icon className="size-4" aria-hidden="true" />
						</button>
					);
				},
			)}
		</div>
	);
}

export function GmStageReset({ mobile = false }: { mobile?: boolean }) {
	const { selectedItem, liveMaterialized, updateSelectedItem } = useGmStage();
	return (
		<button
			type="button"
			className={cn(
				stageActionClass,
				"h-8",
				mobile && "h-9 min-w-9 rounded-lg bg-md-surface-container-high",
			)}
			onClick={() => {
				const live = liveMaterialized.items.find(
					(item) => item.characterId === selectedItem?.characterId,
				);
				updateSelectedItem({
					x: live?.x ?? 50,
					y: 0,
					scale: 1,
					flipX: false,
				});
			}}
		>
			<RotateCcw className="size-3.5" aria-hidden="true" />
			{t(mobile ? "gm.stageStudio.resetShort" : "gm.stageStudio.resetStation")}
		</button>
	);
}

export function GmStageContextPill({
	stageRoot,
}: {
	stageRoot: RefObject<HTMLDivElement | null>;
}) {
	const stage = useGmStage();
	const windowLayout = useOptionalGmFloating()?.layout;
	const anchorRef = useRef<HTMLDivElement>(null);
	const pillRef = useRef<HTMLDivElement>(null);
	const {
		selectedId,
		selectedItem,
		selectedCharacter,
		fineTuneOpen,
		canEditStage,
		hasUnsavedDraft,
		hasLiveConflict,
	} = stage;

	useLayoutEffect(() => {
		const root = stageRoot.current;
		const anchor = anchorRef.current;
		const pill = pillRef.current;
		if (!root || !anchor || !pill) return;
		let animationFrame = 0;
		const bounds = () =>
			root.querySelector<HTMLElement>("[data-canonical-stage]") ?? root;
		const portrait = () =>
			root.querySelector<HTMLElement>(
				'[data-selected="true"] [data-stage-selection-bounds]',
			);
		const notice = () =>
			root.querySelector<HTMLElement>("[data-gm-desktop-stage-notice]");
		const dialogue = () =>
			root.querySelector<HTMLElement>("[data-gm-desktop-dialogue]");
		const position = () => {
			const actor = portrait()?.getBoundingClientRect();
			const frame = bounds().getBoundingClientRect();
			if (!actor || !frame.width) return;
			const container = root.getBoundingClientRect();
			const stageNotice = notice()?.getBoundingClientRect();
			const dialogueRect = dialogue()?.getBoundingClientRect();
			const width = anchor.offsetWidth;
			const top = Math.max(
				frame.top + 88,
				container.top + readDynamicTopSafe() - 8,
				(stageNotice?.bottom ?? 0) + 9,
			);
			const bottom = Math.min(
				frame.bottom - 12,
				dialogueRect?.height ? dialogueRect.top - 12 : Infinity,
			);
			const available = Math.max(0, bottom - top);
			const popover = anchor.querySelector<HTMLElement>("[data-gm-fine-tune]");
			const pillHeight = pill.offsetHeight;
			if (popover)
				popover.style.maxHeight = `${Math.max(0, available - pillHeight - 6)}px`;
			const height = anchor.offsetHeight;
			const point = (x: number, y: number) => ({
				x: clampNumber(x, frame.left + 12, frame.right - width - 12),
				y: clampNumber(y, top, bottom - height),
			});
			const panels = [
				...document.querySelectorAll<HTMLElement>(
					'[data-gm-floating-layer]:not([hidden]) [data-slot="gm-floating-window"]',
				),
			].map((element) => element.getBoundingClientRect());
			const frameCenter = frame.left + frame.width / 2;
			let corridorLeft = frame.left + 12;
			let corridorRight = frame.right - 12;
			for (const panel of panels) {
				if (panel.left < frameCenter)
					corridorLeft = Math.max(corridorLeft, panel.right + 12);
				if (panel.right > frameCenter)
					corridorRight = Math.min(corridorRight, panel.left - 12);
			}
			const centered = actor.left + actor.width / 2 - width / 2;
			const preferred = point(
				clampNumber(
					centered,
					corridorLeft,
					Math.max(corridorLeft, corridorRight - width),
				),
				actor.top - pillHeight - 10,
			);
			const clears = ({ x, y }: { x: number; y: number }, rects: DOMRect[]) =>
				rects.every(
					(rect) =>
						x + width + 6 <= rect.left ||
						x >= rect.right + 6 ||
						y + height + 6 <= rect.top ||
						y >= rect.bottom + 6,
				);
			let placement = preferred;
			if (!clears(preferred, panels)) {
				const portraits = [
					...root.querySelectorAll<HTMLElement>(
						"[data-stage-selection-bounds]",
					),
				].map((element) => element.getBoundingClientRect());
				placement =
					[
						point(centered, preferred.y),
						point(frame.left + (frame.width - width) / 2, top),
						point(actor.right + 12, actor.top),
						point(actor.left - width - 12, actor.top),
					].find(
						(candidate) => clears(candidate, panels) && clears(candidate, portraits),
					) ?? point(centered, preferred.y);
			}
			const { x, y } = placement;
			anchor.style.left = `${x - container.left}px`;
			anchor.style.top = `${y - container.top}px`;
		};
		position();
		const observer =
			typeof ResizeObserver === "function"
				? new ResizeObserver(position)
				: null;
		for (const element of [bounds(), portrait(), notice(), dialogue(), pill]) {
			if (element) observer?.observe(element);
		}
		const actorMotion = root.querySelector<HTMLElement>(
			'[data-selected="true"]',
		);
		function followTransition() {
			position();
			if (
				actorMotion
					?.getAnimations?.()
					.some((animation) => animation.playState === "running")
			)
				animationFrame = window.requestAnimationFrame(followTransition);
		}
		animationFrame = window.requestAnimationFrame(followTransition);
		window.addEventListener("resize", position);
		return () => {
			observer?.disconnect();
			window.cancelAnimationFrame(animationFrame);
			window.removeEventListener("resize", position);
		};
	}, [
		stageRoot,
		selectedId,
		selectedItem,
		fineTuneOpen,
		canEditStage,
		hasUnsavedDraft,
		hasLiveConflict,
		stage.messages,
		stage.displayExpressions,
		windowLayout,
	]);

	if (!canEditStage || !selectedItem || !selectedCharacter) return null;
	const { portraits } = selectedCharacter;
	const expression =
		stage.displayExpressions[selectedItem.characterId] ??
		selectedCharacter.currentExpressionKey ??
		(portraits.find((portrait) => portrait.isDefault) ?? portraits[0])
			?.expressionKey;

	return (
		<div
			ref={anchorRef}
			data-gm-context-pill=""
			className="absolute z-20 hidden w-max max-w-[calc(100%-1.5rem)] flex-col items-start gap-1.5 lg:flex"
		>
			<div
				ref={pillRef}
				role="group"
				aria-label={t("gm.stageStudio.selectedTitle")}
				className="stage-glass shadow-card flex h-10 min-w-0 max-w-full items-center gap-0.5 rounded-full px-1.5"
			>
				<span className="flex min-w-0 items-center gap-1.5 px-1.5 text-label-medium">
					<strong className="max-w-32 truncate text-md-on-surface">
						{selectedCharacter.name}
					</strong>
					<span className="shrink-0 text-md-on-surface-variant tabular-nums">
						{t("gm.stageStudio.scaleReadout", {
							value: Math.round(selectedItem.scale * 100),
						})}
					</span>
				</span>
				<GmStageDivider />
				{portraits.length > 1 ? (
					<>
						<Select
							value={expression}
							onValueChange={(key) =>
								stage.handleChangeExpression(selectedItem.characterId, key)
							}
						>
							<SelectTrigger
								aria-label={t("gm.stageStudio.previewExpression")}
								className="h-8 w-auto max-w-28 shrink-0 gap-1.5 rounded-full border-md-outline-variant/70 bg-md-surface-container-high/80 px-2.5 text-label-medium text-md-on-surface"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent position="popper">
								{portraits.map((portrait) => (
									<SelectItem
										key={portrait.expressionKey}
										value={portrait.expressionKey}
									>
										{portrait.label || portrait.expressionKey}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<GmStageDivider />
					</>
				) : null}
				<button
					type="button"
					aria-label={t("gm.stageStudio.flipX")}
					title={t("gm.stageStudio.flipX")}
					aria-pressed={selectedItem.flipX}
					className={cn(
						stageActionClass,
						"size-8 px-0",
						selectedItem.flipX && stageSelectedClass,
					)}
					onClick={() =>
						stage.updateSelectedItem({ flipX: !selectedItem.flipX })
					}
				>
					<FlipHorizontal2 className="size-4" aria-hidden="true" />
				</button>
				<GmStageDivider />
				<GmStageLayerActions />
				<GmStageDivider />
				<button
					type="button"
					aria-expanded={fineTuneOpen}
					className={cn(
						stageActionClass,
						"h-8",
						fineTuneOpen ? stageSelectedClass : "text-md-tertiary",
					)}
					onClick={() => stage.setFineTuneOpen(!fineTuneOpen)}
				>
					<SlidersHorizontal className="size-3.5" aria-hidden="true" />
					{t("gm.stageStudio.fineTune")}
				</button>
				<GmStageDivider />
				<button
					type="button"
					className={cn(stageActionClass, "h-8 text-danger hover:text-danger")}
					onClick={() => stage.toggleCharacterOnStage(selectedItem.characterId)}
				>
					{t("gm.stageStudio.takeOffStageShort")}
				</button>
			</div>
			{fineTuneOpen ? (
				<div
					data-gm-fine-tune=""
					className="bg-md-surface-container-low/95 border-md-outline-variant/60 shadow-dropdown grid w-64 gap-1 overflow-y-auto rounded-lg-inc border p-2.5 backdrop-blur-xl"
				>
					<GmStageSliders />
					<div className="flex items-center justify-between border-t border-md-outline-variant/50 pt-1.5">
						<GmStageLayerActions all />
						<GmStageReset />
					</div>
				</div>
			) : null}
		</div>
	);
}
