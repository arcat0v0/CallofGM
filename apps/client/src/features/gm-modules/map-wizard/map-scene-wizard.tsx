import type { CreateSessionMapCommand, SceneDto } from "@cogm/shared";
import { ArrowLeft, ArrowRight, MapPlus, Pencil } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getRuleComponent } from "@/rules/registry";
import { BackgroundStep } from "./background-step";
import { GridStep } from "./grid-step";
import { ReviewStep } from "./review-step";
import {
	blankGridDraft,
	buildCreateSceneRequest,
	buildMapConfig,
	canAdvance,
	createDraft,
	nextSortOrder,
	nextStep,
	previousStep,
	WIZARD_STEPS,
	type WizardDraft,
	type WizardStep,
} from "./wizard-model";

type MapSceneWizardProps = {
	ruleId: string | null;
	scenes: readonly SceneDto[];
	onOpenChange: (open: boolean) => void;
} & (
	| {
			moduleId: string;
			onCreated: (scene: SceneDto, edit: boolean) => void | Promise<void>;
	  }
	| { onCreateSessionMap: (command: CreateSessionMapCommand) => Promise<void> }
);

/** 模组创建可复用模板，团内直接创建并切换到独立地图。 */
export function MapSceneWizard(props: MapSceneWizardProps) {
	const { ruleId, scenes, onOpenChange } = props;
	const inSession = "onCreateSessionMap" in props;
	const [step, setStep] = useState<WizardStep>("background");
	// 默认网格的每格距离与单位来自本模组规则的测量策略（客户端规则组件）
	const [draft, setDraft] = useState<WizardDraft>(() =>
		createDraft(getRuleComponent(ruleId)?.measurementPolicy ?? null),
	);
	const [creating, setCreating] = useState(false);
	const index = WIZARD_STEPS.indexOf(step);
	const patch = (next: Partial<WizardDraft>) =>
		setDraft((current) => ({ ...current, ...next }));
	const advanceable = canAdvance(step, draft);
	const stepTitle = t(`gm.module.mapWizard.step.${step}`);
	const sortOrder = useMemo(() => nextSortOrder(scenes), [scenes]);

	async function create(edit: boolean) {
		if (creating || step !== "review" || !advanceable) {
			return;
		}
		setCreating(true);
		try {
			const fallbackName = t("gm.module.mapWizard.review.defaultName");
			if (inSession) {
				await props.onCreateSessionMap({
					name: draft.name.trim() || fallbackName,
					map: buildMapConfig(draft),
					activate: true,
				});
				return;
			}
			const scene = await api<SceneDto>(
				`/gm/modules/${encodeURIComponent(props.moduleId)}/scenes`,
				{
					method: "POST",
					body: JSON.stringify(
						buildCreateSceneRequest(draft, { sortOrder, fallbackName }),
					),
				},
			);
			await props.onCreated(scene, edit);
		} catch (error) {
			toast.error(errorText(error, "gm.module.mapWizard.createFailed"));
			setCreating(false);
		}
	}

	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open && creating) {
					return;
				}
				onOpenChange(open);
			}}
		>
			<DialogContent
				className={cn(
					"max-h-[calc(100dvh-1rem)] max-sm:top-2 max-sm:translate-y-0",
					step === "grid" ? "sm:max-w-5xl" : "sm:max-w-xl",
				)}
			>
				<DialogHeader>
					<DialogTitle>{t("gm.module.mapWizard.title")}</DialogTitle>
					<DialogDescription>
						{t("gm.module.mapWizard.stepOf", {
							current: index + 1,
							total: WIZARD_STEPS.length,
							name: stepTitle,
						})}
					</DialogDescription>
					<Progress
						value={((index + 1) / WIZARD_STEPS.length) * 100}
						aria-label={t("gm.module.mapWizard.progress")}
					/>
				</DialogHeader>

				<div className="min-h-0">
					{step === "background" ? (
						<BackgroundStep
							scenes={scenes}
							background={draft.background}
							onBlankMap={
								inSession
									? () => {
											setDraft(blankGridDraft);
											setStep("grid");
										}
									: undefined
							}
							onBackgroundChange={(background) => patch({ background, blank: false })}
						/>
					) : null}
					{step === "grid" ? (
						<GridStep draft={draft} ruleId={ruleId} onChange={patch} />
					) : null}
					{step === "review" ? (
						<ReviewStep
							draft={draft}
							inSession={inSession}
							disabled={creating}
							onNameChange={(name) => patch({ name })}
						/>
					) : null}
				</div>

				<DialogFooter>
					<Button
						type="button"
						variant="tertiary"
						disabled={creating}
						onClick={() =>
							index === 0 ? onOpenChange(false) : setStep(previousStep(step))
						}
					>
						{index === 0 ? null : <ArrowLeft />}
						{index === 0 ? t("common.cancel") : t("gm.module.mapWizard.back")}
					</Button>
					{step === "review" && inSession ? (
						<Button
							type="button"
							variant="primary"
							disabled={creating || !advanceable}
							onClick={() => void create(false)}
						>
							<MapPlus />
							{t("gm.workbench.createAndSwitch")}
						</Button>
					) : step === "review" ? (
						<>
							<Button
								type="button"
								variant="tonal"
								disabled={creating || !advanceable}
								onClick={() => void create(false)}
							>
								<MapPlus />
								{t("gm.module.mapWizard.createOnly")}
							</Button>
							<Button
								type="button"
								variant="primary"
								disabled={creating || !advanceable}
								onClick={() => void create(true)}
							>
								<Pencil />
								{t("gm.module.mapWizard.createAndEdit")}
							</Button>
						</>
					) : (
						<Button
							type="button"
							variant="primary"
							disabled={!advanceable}
							onClick={() => setStep(nextStep(step))}
						>
							{t("gm.module.mapWizard.next")}
							<ArrowRight />
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
