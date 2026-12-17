import { Check, Skull, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GmPanelShell } from "@/features/gm-console/gm-panel-fields";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { cn } from "@/lib/utils";
import type { RuleStateEditorProps } from "../types";
import { CocSanitySection } from "./sanity-panel";
import { cocStatusLabels, parseCocSheet, parseCocState } from "./sheet-data";
import { CocSpellSection } from "./spell-panel";

type StatKey = "hp" | "mp" | "san";

const STATS: Array<{
	key: StatKey;
	maxKey: "maxHp" | "maxMp" | "maxSan";
	label: string;
}> = [
	{ key: "hp", maxKey: "maxHp", label: "HP" },
	{ key: "mp", maxKey: "maxMp", label: "MP" },
	{ key: "san", maxKey: "maxSan", label: "SAN" },
];

function clampNumber(
	value: string,
	min: number,
	max: number,
	fallback: number,
): number {
	const parsed = Number.parseInt(value, 10);
	if (Number.isNaN(parsed)) {
		return fallback;
	}
	return Math.min(max, Math.max(min, parsed));
}

export function CocStateEditor({ character, onClose }: RuleStateEditorProps) {
	const state = parseCocState(character.state);
	const [values, setValues] = useState<Record<string, string>>({});
	const [delta, setDelta] = useState("1");
	const [tag, setTag] = useState("");
	const [deathConfirmation, setDeathConfirmation] = useState(false);
	const dead = state?.statuses.includes("dead") === true;

	useEffect(() => {
		const next = parseCocState(character.state);
		setValues(
			next
				? {
						hp: String(next.hp),
						maxHp: String(next.maxHp),
						mp: String(next.mp),
						maxMp: String(next.maxMp),
						san: String(next.san),
						maxSan: String(next.maxSan),
						luck: String(next.luck),
					}
				: {},
		);
		setDelta("1");
		setTag("");
	}, [character.state]);

	function send(payload: Record<string, unknown>) {
		if (!character) {
			return;
		}
		const sent = sendSessionCommand("state:edit", {
			characterId: character.characterId,
			edit: payload,
		});
		if (!sent) {
			toast.error(t("chat.notConnected"));
		}
	}

	function applyValues() {
		if (!character) {
			return;
		}
		send({
			hp: clampNumber(values.hp ?? "", 0, 99, state?.hp ?? 0),
			maxHp: clampNumber(values.maxHp ?? "", 1, 99, state?.maxHp ?? 1),
			mp: clampNumber(values.mp ?? "", 0, 99, state?.mp ?? 0),
			maxMp: clampNumber(values.maxMp ?? "", 0, 99, state?.maxMp ?? 0),
			san: clampNumber(values.san ?? "", 0, 99, state?.san ?? 0),
			maxSan: clampNumber(values.maxSan ?? "", 0, 99, state?.maxSan ?? 0),
			luck: clampNumber(values.luck ?? "", 0, 99, state?.luck ?? 0),
		});
	}

	function applyDelta(stat: StatKey) {
		const amount = Number.parseInt(delta, 10);
		if (Number.isNaN(amount) || amount === 0) {
			return;
		}
		send({ [`${stat}Delta`]: amount });
	}

	function applyLuckDelta() {
		const amount = Number.parseInt(delta, 10);
		if (Number.isNaN(amount) || amount === 0) {
			return;
		}
		send({ luckDelta: amount });
	}

	function recoverLuck() {
		if (!character) {
			return;
		}
		const sent = sendSessionCommand("rule:action", {
			action: "recover-luck",
			characterId: character.characterId,
		});
		if (!sent) {
			toast.error(t("chat.notConnected"));
		}
	}

	function toggleStatus(flag: string, on: boolean) {
		send(on ? { removeStatuses: [flag] } : { addStatuses: [flag] });
	}

	function addTag() {
		const next = tag.trim();
		if (!next) {
			return;
		}
		send({ addTags: [next] });
		setTag("");
	}
	return (
		<GmPanelShell
			title={
				character
					? `${character.name} · ${t("gm.workbench.editState")}`
					: t("gm.workbench.editState")
			}
			subtitle={t("gm.workbench.stateScope")}
			onClose={onClose}
			className="max-h-[calc(100dvh-48px)] shadow-modal"
			footer={
				<div className="flex justify-end gap-2">
					<Button
						type="button"
						variant="tertiary"
						className="h-10"
						onClick={onClose}
					>
						{t("common.close")}
					</Button>
					<Button
						type="button"
						variant="primary"
						className="h-10 px-4"
						disabled={!character}
						onClick={applyValues}
					>
						{t("gm.workbench.applyValues")}
					</Button>
				</div>
			}
		>
			{!character ? (
				<p className="text-md-on-surface-variant text-body-medium">
					{t("gm.console.noTarget")}
				</p>
			) : (
				<div className="flex flex-col gap-4">
					<div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
						{STATS.map((stat) => (
							<div
								key={stat.key}
								className="bg-md-surface-container-high border-field-border focus-within:border-field-border-focus focus-within:ring-focus-ring/35 flex flex-col gap-2 rounded-lg border p-3 inset-shadow-2xs inset-shadow-field-highlight transition-[border-color,box-shadow] duration-200 ease-standard-fast-effects focus-within:ring-4"
							>
								<span className="text-md-on-surface-variant text-label-medium-emph">
									{stat.label}
								</span>
								<div className="flex items-center gap-1">
									<Input
										value={values[stat.key] ?? ""}
										inputMode="numeric"
										aria-label={`${stat.label} ${t("gm.workbench.currentValue")}`}
										className="h-8 rounded-none border-0 bg-transparent px-1 py-0 text-label-large hover:bg-transparent focus-visible:ring-0"
										autoFocus={stat.key === "hp"}
										onChange={(event) =>
											setValues((current) => ({
												...current,
												[stat.key]: event.target.value,
											}))
										}
									/>
									<span className="text-md-on-surface-variant/60">/</span>
									<Input
										value={values[stat.maxKey] ?? ""}
										inputMode="numeric"
										aria-label={`${stat.label} ${t("gm.workbench.maxValue")}`}
										className="h-8 rounded-none border-0 bg-transparent px-1 py-0 text-label-large hover:bg-transparent focus-visible:ring-0"
										onChange={(event) =>
											setValues((current) => ({
												...current,
												[stat.maxKey]: event.target.value,
											}))
										}
									/>
								</div>
							</div>
						))}
					</div>

					<div className="bg-md-surface-container-high border-field-border flex flex-col gap-2 rounded-lg border p-3 inset-shadow-2xs inset-shadow-field-highlight">
						<div className="flex flex-wrap items-center gap-2">
							<span className="text-md-on-surface-variant text-label-medium-emph">
								{t("coc7e.sheet.luck")}
							</span>
							<Input
								value={values.luck ?? ""}
								inputMode="numeric"
								aria-label={t("coc7e.workbench.currentLuck")}
								className="h-8 w-20 rounded-none border-0 bg-transparent px-1 py-0 text-label-large hover:bg-transparent focus-visible:ring-0"
								onChange={(event) =>
									setValues((current) => ({
										...current,
										luck: event.target.value,
									}))
								}
							/>
							<span className="text-md-on-surface-variant/60">/ 99</span>
							<div className="ml-auto flex flex-wrap items-center gap-2">
								<Button
									type="button"
									variant="tertiary"
									size="sm"
									className="h-9"
									onClick={applyLuckDelta}
								>
									± {delta} {t("coc7e.sheet.luck")}
								</Button>
								<Button
									type="button"
									variant="tertiary"
									size="sm"
									className="h-9"
									onClick={recoverLuck}
								>
									<Sparkles className="size-4" />
									{t("coc7e.workbench.recoverLuck")}
								</Button>
							</div>
						</div>
						<span className="text-md-on-surface-variant text-label-small">
							{t("coc7e.workbench.recoverLuckHint")}
						</span>
					</div>

					<div className="flex flex-col gap-2">
						<span className="text-md-on-surface-variant text-label-medium">
							{t("gm.workbench.deltaHint")}
						</span>
						<div className="flex flex-wrap items-center gap-2">
							<Input
								value={delta}
								inputMode="numeric"
								aria-label={t("gm.console.stateDelta")}
								className="h-10 w-24 shrink-0"
								onChange={(event) => setDelta(event.target.value)}
							/>
							{STATS.map((stat) => (
								<Button
									key={stat.key}
									type="button"
									variant="tertiary"
									size="sm"
									className="h-10 min-w-[4.5rem] flex-1 gap-1.5"
									onClick={() => applyDelta(stat.key)}
								>
									± {stat.label}
								</Button>
							))}
						</div>
					</div>

					{state ? (
						<CocSanitySection
							characterId={character.characterId}
							state={state}
							mode="gm"
						/>
					) : null}

					{state ? (
						<CocSpellSection
							characterId={character.characterId}
							sheet={parseCocSheet(character.sheet)}
							state={state}
							mode="gm"
						/>
					) : null}

					<div className="flex flex-col gap-2">
						<span className="text-md-on-surface-variant text-label-medium-emph">
							{t("gm.workbench.statusFlags")}
						</span>
						<div className="flex flex-wrap gap-1.5">
							{Object.entries(cocStatusLabels)
								.filter(([flag]) => flag !== "dead")
								.map(([flag, label]) => {
									const on = Boolean(
										state?.statuses.some((item) => item === flag),
									);
									return (
										<Button
											key={flag}
											type="button"
											size="sm"
											variant={on ? "dangerSoft" : "tertiary"}
											className={cn(
												"h-8 gap-1.5",
												on
													? "border-danger/30 border"
													: "border-md-outline-variant/50 border",
											)}
											aria-pressed={on}
											onClick={() => toggleStatus(flag, on)}
										>
											{on ? <Check className="size-3" /> : null}
											{label}
										</Button>
									);
								})}
						</div>
					</div>

					<div className="border-md-outline-variant/60 flex flex-wrap items-center justify-between gap-2 border-t pt-3">
						<span
							className={
								dead
									? "text-danger text-label-medium-emph"
									: "text-md-on-surface-variant text-label-medium"
							}
						>
							{dead
								? t("gm.workbench.characterDead")
								: t("gm.workbench.lifeStatus")}
						</span>
						<Button
							type="button"
							size="sm"
							variant={dead ? "outline" : "dangerSoft"}
							disabled={!state}
							onClick={() => setDeathConfirmation(true)}
						>
							<Skull className="size-4" />
							{t(dead ? "gm.workbench.restoreLife" : "gm.workbench.markDead")}
						</Button>
						<ConfirmDialog
							open={deathConfirmation}
							onOpenChange={setDeathConfirmation}
							icon={Skull}
							title={t(
								dead
									? "gm.workbench.restoreLifeTitle"
									: "gm.workbench.markDeadTitle",
								{ name: character.name },
							)}
							description={t(
								dead
									? "gm.workbench.restoreLifeDescription"
									: "gm.workbench.markDeadDescription",
							)}
							confirmLabel={t(
								dead ? "gm.workbench.restoreLife" : "gm.workbench.markDead",
							)}
							variant={dead ? "warning" : "danger"}
							onConfirm={() => {
								toggleStatus("dead", dead);
								setDeathConfirmation(false);
							}}
						/>
					</div>

					<div className="flex flex-col gap-2">
						<span className="text-md-on-surface-variant text-label-medium-emph">
							{t("gm.workbench.tags")}
						</span>
						{state && state.tags.length > 0 ? (
							<div className="flex flex-wrap gap-1.5">
								{state.tags.map((item) => (
									<Button
										key={item}
										type="button"
										size="sm"
										variant="tertiary"
										className="h-8"
										onClick={() => send({ removeTags: [item] })}
									>
										{item} ×
									</Button>
								))}
							</div>
						) : (
							<p className="text-md-on-surface-variant/75 text-label-small">
								{t("gm.workbench.noTags")}
							</p>
						)}
						<div className="flex gap-1.5">
							<Input
								value={tag}
								placeholder={t("gm.console.tagPlaceholder")}
								className="h-10"
								onChange={(event) => setTag(event.target.value)}
							/>
							<Button
								type="button"
								variant="tertiary"
								size="sm"
								className="h-10"
								onClick={addTag}
							>
								{t("gm.console.addTag")}
							</Button>
						</div>
					</div>

					{state &&
					(state.growthMarks.length > 0 ||
						state.hiddenGrowthMarks.length > 0) ? (
						<p className="text-md-on-surface-variant text-label-small">
							{t("coc7e.gm.growth", {
								marks: [
									...state.growthMarks,
									...state.hiddenGrowthMarks.map((mark) =>
										t("coc7e.gm.hiddenGrowth", { mark }),
									),
								].join(t("common.listSeparator")),
							})}
						</p>
					) : null}
				</div>
			)}
		</GmPanelShell>
	);
}
