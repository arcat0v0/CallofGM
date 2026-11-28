import { daggerheart, type SnapshotCharacter } from "@cogm/shared";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { t, useI18nVersion } from "@/i18n";
import type {
	RuleCreationEditorProps,
	RuleSessionSheetProps,
	RuleSheetViewerProps,
	RuleStateEditorProps,
	RuleTurnTrackerControlsProps,
} from "../types";
import { stateBars, statusLabelsOfState } from "./token";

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
				<p className="whitespace-pre-wrap">{background || parsed.background}</p>
			)}
		</section>
	);
}

export function DaggerheartCreationEditor({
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
			<label className="block space-y-1">
				<span>{t("daggerheart.sheet.level")}</span>
				<Input
					type="number"
					min={1}
					max={10}
					value={current.level}
					onChange={(event) => {
						const level = event.currentTarget.valueAsNumber;
						if (daggerheart.Level.safeParse(level).success)
							onChange({ ...current, level });
					}}
				/>
			</label>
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

function StateDisplay({ character }: { character: SnapshotCharacter }) {
	useI18nVersion();
	const value = character.state ?? character.publicState;
	const bars = stateBars(value);
	const labels = statusLabelsOfState(value);
	if (!bars.length && !labels.length) return null;
	return (
		<div className="space-y-2 text-body-medium">
			<dl className="grid grid-cols-2 gap-2">
				{bars.map(({ key, label, current, max }) => (
					<div key={key}>
						<dt>{label}</dt>
						<dd>
							{current} / {max}
						</dd>
					</div>
				))}
			</dl>
			{labels.length > 0 && <p>{labels.join(" · ")}</p>}
		</div>
	);
}

export function DaggerheartSessionSheet({ target }: RuleSessionSheetProps) {
	return (
		<div className="space-y-4">
			<StateDisplay character={target} />
			<DaggerheartSheetViewer sheet={target.sheet} background="" />
		</div>
	);
}

export function DaggerheartStateView({
	character,
	onClose,
}: RuleStateEditorProps) {
	return (
		<div className="space-y-3">
			<StateDisplay character={character} />
			<Button type="button" variant="outline" onClick={onClose}>
				{t("common.close")}
			</Button>
		</div>
	);
}

export function PendingRolls() {
	useI18nVersion();
	return (
		<p className="text-body-medium text-md-on-surface-variant">
			{t("daggerheart.rollsPending")}
		</p>
	);
}

const SpotlightViewState = daggerheart.RuleState.pick({
	countdowns: true,
}).extend({
	fear: daggerheart.RuleState.shape.fear.unwrap().optional(),
});

export function SpotlightSummary({ ruleState }: RuleTurnTrackerControlsProps) {
	useI18nVersion();
	const parsed = SpotlightViewState.safeParse(ruleState);
	if (!parsed.success) return null;
	const { fear, countdowns } = parsed.data;
	return (
		<section
			aria-label={t("daggerheart.spotlight")}
			className="space-y-2 text-body-medium"
		>
			{fear && (
				<p>
					{t("daggerheart.fear")} {fear.current} / 12
				</p>
			)}
			{Boolean(countdowns?.length) && (
				<section>
					<h3 className="text-title-small">{t("daggerheart.countdowns")}</h3>
					<ul>
						{countdowns?.map(({ id, name, current, max }) => (
							<li key={id}>
								{name} · {current} / {max}
							</li>
						))}
					</ul>
				</section>
			)}
		</section>
	);
}
