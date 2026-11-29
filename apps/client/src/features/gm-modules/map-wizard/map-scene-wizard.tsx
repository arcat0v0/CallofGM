import type { SceneDto } from "@cogm/shared";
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
	buildCreateSceneRequest,
	canAdvance,
	createDraft,
	nextSortOrder,
	nextStep,
	previousStep,
	WIZARD_STEPS,
	type WizardDraft,
	type WizardStep,
} from "./wizard-model";

/**
 * 新建地图场景向导：选底图 → 自动读取尺寸 → 设网格（含两点对齐，实时预览在真实地图上）→ 命名创建。
 * 创建后（可选）直接打开地图编辑器，在那里预置 NPC token、贴图、笔记与迷雾。
 * 每次打开由父组件重新挂载，草稿随之重置。
 */
export function MapSceneWizard({
	moduleId,
	ruleId,
	scenes,
	onOpenChange,
	onCreated,
}: {
	moduleId: string;
	ruleId: string | null;
	scenes: readonly SceneDto[];
	onOpenChange: (open: boolean) => void;
	/** `edit` 为 true 表示用户选择「创建并编辑」 */
	onCreated: (scene: SceneDto, edit: boolean) => void | Promise<void>;
}) {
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
		if (creating || !canAdvance("review", draft)) {
			return;
		}
		setCreating(true);
		try {
			const scene = await api<SceneDto>(
				`/gm/modules/${encodeURIComponent(moduleId)}/scenes`,
				{
					method: "POST",
					body: JSON.stringify(
						buildCreateSceneRequest(draft, {
							sortOrder,
							fallbackName: t("gm.module.mapWizard.review.defaultName"),
						}),
					),
				},
			);
			await onCreated(scene, edit);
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
							onBackgroundChange={(background) => patch({ background })}
						/>
					) : null}
					{step === "grid" ? (
						<GridStep draft={draft} ruleId={ruleId} onChange={patch} />
					) : null}
					{step === "review" ? (
						<ReviewStep
							draft={draft}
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
					{step === "review" ? (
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
