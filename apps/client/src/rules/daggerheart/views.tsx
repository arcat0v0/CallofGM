import { daggerheart, type SnapshotCharacter } from "@cogm/shared";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t, useI18nVersion } from "@/i18n";
import { GmPanelShell } from "@/features/gm-console/gm-panel-fields";
import { showCommandError, usePlayStore } from "@/stores/play-store";
import type {
	RuleCreationEditorProps,
	RuleSessionSheetProps,
	RuleSheetViewerProps,
	RuleStateEditorProps,
} from "../types";
import { stateBars, statusLabelsOfState } from "./token";
import { ResourceControls } from "./resource-controls";
import { SheetActivities } from "./activities";
import { Controls } from "./checks";
import { useWeapon } from "./attack-range";
import { sendTool } from "./gm-ui";
import { DaggerheartAdvancement } from "./advancement";

export function traitLabel(trait: daggerheart.Trait) {
	return t(`daggerheart.trait.${trait}`);
}

export function parseSheet(value: unknown) {
	const parsed = daggerheart.CharacterSheet.safeParse(value);
	return parsed.success ? parsed.data : null;
}

export function summaryMetrics(value: unknown) {
	const sheet = parseSheet(value);
	if (!sheet) return [];
	const {
		level,
		tier,
		evasion,
		armorScore,
		armorSlots,
		damageThresholds,
		hpSlots,
		stressSlots,
		maxHope,
		proficiency,
	} = daggerheart.deriveCharacter(sheet);
	return [
		{ key: "level", value: level },
		{ key: "tier", value: tier },
		{ key: "evasion", value: evasion },
		{ key: "armorScore", value: armorScore },
		{ key: "armorSlots", value: armorSlots },
		{
			key: "damageThresholds",
			value: `${damageThresholds.major} / ${damageThresholds.severe}`,
		},
		{ key: "hpSlots", value: hpSlots },
		{ key: "stressSlots", value: stressSlots },
		{ key: "maxHope", value: maxHope },
		{ key: "proficiency", value: proficiency },
	].map(({ key, value }) => ({
		key,
		label: t(`daggerheart.sheet.${key}`),
		value: String(value),
	}));
}

export function attributeEntries(value: unknown) {
	const sheet = parseSheet(value);
	return sheet
		? daggerheart.TRAITS.map((trait) => ({
				key: `traits.${trait}`,
				label: traitLabel(trait),
				value: sheet.traits[trait],
			}))
		: [];
}

export function DaggerheartSheetViewer({
	sheet,
	background,
}: RuleSheetViewerProps) {
	useI18nVersion();
	const parsed = parseSheet(sheet);
	if (!parsed) return null;
	return (
		<section className="space-y-3">
			<dl className="grid grid-cols-2 gap-2 text-body-medium">
				{[...summaryMetrics(parsed), ...attributeEntries(parsed)].map(
					({ key, label, value }) => (
						<div key={key}>
							<dt className="text-md-on-surface-variant">{label}</dt>
							<dd>{value}</dd>
						</div>
					),
				)}
			</dl>
			{parsed.experiences.length > 0 && (
				<section>
					<h3 className="text-title-small">
						{t("daggerheart.sheet.experiences")}
					</h3>
					<ul>
						{parsed.experiences.map(({ id, name, modifier }) => (
							<li key={id}>
								{name} {modifier >= 0 ? "+" : ""}
								{modifier}
							</li>
						))}
					</ul>
				</section>
			)}
			{(parsed.domainCards.loadout.length > 0 ||
				parsed.domainCards.vault.length > 0) && (
				<p>
					{t("daggerheart.sheet.domainCards")} ·{" "}
					{parsed.domainCards.loadout.length} / 5
				</p>
			)}
			{(background || parsed.background) && (
				<p className="whitespace-pre-wrap">
					{background || parsed.background}
				</p>
			)}
		</section>
	);
}

export function DaggerheartProfileEditor({
	sheet,
	onChange,
	onValidityChange,
	characterName,
	onCharacterNameChange,
	background,
	onBackgroundChange,
	backgroundRequired,
	identityHeaderSlot,
	children,
	onSubmitAction,
	submitLabel,
	submitPending,
}: RuleCreationEditorProps) {
	useI18nVersion();
	const parsed = parseSheet(sheet);
	const valid =
		parsed !== null &&
		(!onCharacterNameChange || Boolean(characterName?.trim())) &&
		(!backgroundRequired || Boolean(background?.trim()));
	useEffect(() => onValidityChange(valid), [onValidityChange, valid]);
	const current = parsed ?? daggerheart.createBlankSheet();
	return (
		<div className="space-y-4">
			{identityHeaderSlot}
			{onCharacterNameChange && (
				<label className="block space-y-1">
					<span>{t("daggerheart.sheet.name")}</span>
					<Input
						value={characterName ?? ""}
						onChange={(event) => onCharacterNameChange(event.target.value)}
					/>
				</label>
			)}
			{onBackgroundChange && (
				<label className="block space-y-1">
					<span>{t("daggerheart.sheet.background")}</span>
					<Textarea
						value={background ?? ""}
						onChange={(event) => onBackgroundChange(event.target.value)}
					/>
				</label>
			)}
			<DaggerheartSheetViewer sheet={current} background="" />
			{!current.adversary && (
				<DaggerheartAdvancement sheet={current} onChange={onChange} />
			)}
			{children}
			{onSubmitAction && (
				<Button
					type="button"
					disabled={!valid || submitPending}
					onClick={onSubmitAction}
				>
					{submitLabel ?? t("common.save")}
				</Button>
			)}
		</div>
	);
}

function SlotTracks({
	character,
	editable,
}: {
	character: SnapshotCharacter;
	editable: boolean;
}) {
	const state = daggerheart.PublicSessionState.safeParse(character.state);
	if (!state.success) return null;
	const canEdit =
		editable && !["dead", "retired"].includes(state.data.deathStatus ?? "");
	return (
		<div className="grid gap-3 sm:grid-cols-2">
			{stateBars(state.data).map(
				({ key, label, current, max, barClassName }) => (
					<fieldset key={key} className="min-w-0">
						<legend>
							{label} · {current} / {max}
						</legend>
						<div className="flex flex-wrap gap-1">
							{Array.from({ length: max }, (_, index) => {
								const slot = index + 1;
								const marked = slot <= current;
								return (
									<Button
										key={slot}
										type="button"
										variant="outline"
										size="icon-sm"
										disabled={!canEdit}
										aria-label={`${label} ${slot}`}
										aria-pressed={marked}
										className={marked ? barClassName : undefined}
										onClick={() =>
											sendTool(
												"set-slot-track",
												{
													field: key,
													expected: current,
													value: slot === current ? slot - 1 : slot,
												},
												character.characterId,
											)
										}
									>
										{slot}
									</Button>
								);
							})}
						</div>
					</fieldset>
				),
			)}
		</div>
	);
}

function WeaponLine({
	choice,
	slot,
	editable,
	onAttack,
}: {
	choice: daggerheart.CharacterSheet["primaryWeapon"];
	slot: "primary" | "secondary";
	editable: boolean;
	onAttack(): void;
}) {
	const weapon = useWeapon(choice);
	if (!choice || !weapon) return null;
	return (
		<div className="flex flex-wrap items-center justify-between gap-2">
			<span>
				{weapon.name} · {weapon.damageDice} ·{" "}
				{t(`daggerheart.range.${weapon.range}`)}
			</span>
			{editable && (
				<Button type="button" size="sm" variant="outline" onClick={onAttack}>
					{t(
						slot === "primary"
							? "daggerheart.roll.primaryAttack"
							: "daggerheart.roll.secondaryAttack",
					)}
				</Button>
			)}
		</div>
	);
}

export function DaggerheartSessionSheet({
	target,
	characters,
	isGm,
	canPerform,
	ruleState,
}: RuleSessionSheetProps) {
	const [weapon, setWeapon] = useState<"primary" | "secondary" | null>(null);
	const sheet = parseSheet(target.sheet);
	const editable = isGm || canPerform;
	return (
		<div className="space-y-4">
			<SlotTracks character={target} editable={editable} />
			{statusLabelsOfState(target.state).length > 0 && (
				<p>{statusLabelsOfState(target.state).join(" · ")}</p>
			)}
			{sheet && (
				<div className="space-y-2">
					<WeaponLine
						choice={sheet.primaryWeapon}
						slot="primary"
						editable={editable}
						onAttack={() => setWeapon("primary")}
					/>
					<WeaponLine
						choice={sheet.secondaryWeapon}
						slot="secondary"
						editable={editable}
						onAttack={() => setWeapon("secondary")}
					/>
					{editable && weapon && (
						<Controls
							key={weapon}
							initialWeapon={weapon}
							character={target}
							characters={characters}
							gm={isGm}
							disabled={false}
							hidden={false}
							ruleState={ruleState}
							onError={showCommandError}
							onSubmitted={() => setWeapon(null)}
						/>
					)}
				</div>
			)}
			<DaggerheartSheetViewer sheet={target.sheet} background="" />
			{(isGm || canPerform) && (
				<SheetActivities character={target} characters={characters} />
			)}
		</div>
	);
}

export function DaggerheartStateView({
	character,
	onClose,
}: RuleStateEditorProps) {
	const characters = usePlayStore((state) => state.characters);
	const ruleState = usePlayStore((state) => state.ruleState);
	return (
		<GmPanelShell
			title={`${character.name} · ${t("gm.workbench.editState")}`}
			subtitle={t("gm.workbench.stateScope")}
			onClose={onClose}
			className="max-h-[calc(100dvh-48px)] shadow-modal"
		>
			<SlotTracks character={character} editable />
			{statusLabelsOfState(character.state).length > 0 && (
				<p>{statusLabelsOfState(character.state).join(" · ")}</p>
			)}
			<ResourceControls
				character={character}
				characters={characters}
				gm
				ruleState={ruleState}
				onError={showCommandError}
			/>
		</GmPanelShell>
	);
}
