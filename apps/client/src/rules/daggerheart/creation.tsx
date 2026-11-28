import { daggerheart, type ContentEntryDto } from "@cogm/shared";
import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { searchContentEntries } from "@/features/content-library/content-api";
import { t, useI18nVersion } from "@/i18n";
import { useIdentityStore } from "@/stores/identity-store";
import type { RuleCreationEditorProps } from "../types";
import {
	DaggerheartProfileEditor,
	DaggerheartSheetViewer,
	traitLabel,
} from "./views";

const types = [
	"class",
	"subclass",
	"ancestry",
	"community",
	"domain",
	"domainCard",
	"weapon",
	"armor",
];

export function useDaggerheartCatalog() {
	const [entries, setEntries] = useState<ContentEntryDto[]>();
	const [failed, setFailed] = useState(false);
	useEffect(() => {
		let active = true;
		Promise.all(
			types.map(async (type) => {
				const rows: ContentEntryDto[] = [];
				let cursor: string | null = null;
				do {
					const page = await searchContentEntries({
						ruleId: "daggerheart",
						type,
						cursor,
						limit: 100,
					});
					rows.push(...page.items);
					cursor = page.nextCursor;
				} while (cursor && active);
				return rows;
			}),
		)
			.then((rows) => {
				if (active) setEntries(rows.flat());
			})
			.catch(() => {
				if (active) setFailed(true);
			});
		return () => {
			active = false;
		};
	}, []);
	const catalog = useMemo(
		() => new Map(entries?.map((row) => [daggerheart.creationKey(row), row])),
		[entries],
	);
	return { entries, catalog, failed };
}

export function Choice({
	label,
	value,
	options,
	onChange,
}: {
	label: string;
	value?: string | undefined;
	options: { value: string; label: string }[];
	onChange: (value: string) => void;
}) {
	const id = useId();
	return (
		<div className="min-w-0 space-y-1">
			<label htmlFor={id}>{label}</label>
			<Select value={value ?? ""} onValueChange={onChange}>
				<SelectTrigger id={id}>
					<SelectValue placeholder="请选择" />
				</SelectTrigger>
				<SelectContent position="popper">
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							{option.label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

export const refOf = ({ packId, entryId }: ContentEntryDto) => ({
	packId,
	entryId,
});
export const refKey = (value: unknown) => {
	const parsed = daggerheart.EntryReference.safeParse(value);
	return parsed.success ? daggerheart.creationKey(parsed.data) : undefined;
};

const stepNames = [
	"职业",
	"子职",
	"血统",
	"社群",
	"特质",
	"装备",
	"背景",
	"经历",
	"领域卡",
	"关系",
];

function GuidedCreation(props: RuleCreationEditorProps) {
	useI18nVersion();
	const { entries, catalog, failed } = useDaggerheartCatalog();
	const role = useIdentityStore((state) => state.account?.role);
	const [step, setStep] = useState(0);
	const parsed = daggerheart.CharacterSheet.safeParse(props.sheet);
	const sheet = parsed.success ? parsed.data : daggerheart.createBlankSheet();
	const update = (patch: Partial<daggerheart.CharacterSheet>) =>
		props.onChange({ ...sheet, ...patch });
	const change = (key: keyof daggerheart.CharacterSheet, value: unknown) =>
		update({ [key]: value });
	const profession = daggerheart.catalogEntry(catalog, "class", sheet.class);
	const errors = daggerheart.creationErrors(sheet, catalog);
	const valid =
		errors.length === 0 &&
		Boolean(props.characterName?.trim()) &&
		(!props.backgroundRequired || Boolean(props.background?.trim()));
	const onValidity = props.onValidityChange;
	useEffect(() => onValidity(valid), [onValidity, valid]);

	const rows = (type: string) =>
		(entries ?? []).filter((row) => row.type === type);
	const pick = (
		label: string,
		value: unknown,
		options: ContentEntryDto[],
		set: (ref: daggerheart.EntryReference) => void,
		clear?: () => void,
	) => (
		<Choice
			label={label}
			value={refKey(value) ?? (clear ? "none" : undefined)}
			options={[
				...(clear ? [{ value: "none", label: "无" }] : []),
				...options.map((row) => ({
					value: daggerheart.creationKey(row),
					label: row.name,
				})),
			]}
			onChange={(key) => {
				if (key === "none") {
					clear?.();
					return;
				}
				const row = catalog.get(key);
				if (row) set(refOf(row));
			}}
		/>
	);
	const ancestry = (index: number, ref?: daggerheart.EntryReference) => {
		const refs = sheet.ancestry.map((item) => item.entry);
		if (ref) refs[index] = ref;
		else refs.splice(index);
		update({
			ancestry: refs.map((entry, i) => {
				const data = daggerheart.catalogEntry(catalog, "ancestry", entry);
				const feature = data?.features[i];
				return {
					entry,
					...(refs.length === 2 && feature ? { featureId: feature.id } : {}),
				};
			}),
		});
	};
	const primary = daggerheart.catalogEntry(
		catalog,
		"weapon",
		sheet.primaryWeapon,
	);
	const choices = [
		pick("职业", sheet.class, rows("class"), (ref) =>
			update({
				class: ref,
				subclass: null,
				backgroundAnswers: [],
				connections: [],
				domainCards: { loadout: [], vault: [] },
			}),
		),
		pick(
			"基础子职",
			sheet.subclass,
			rows("subclass").filter((row) => {
				const data = daggerheart.catalogEntry(catalog, "subclass", refOf(row));
				return Boolean(
					data?.foundation.length &&
					daggerheart.sameReference(data.class, sheet.class),
				);
			}),
			(ref) => change("subclass", ref),
		),
		<div className="grid gap-3 md:grid-cols-2">
			{pick(
				"血统",
				sheet.ancestry[0]?.entry,
				rows("ancestry").filter(
					(row) =>
						!daggerheart.sameReference(refOf(row), sheet.ancestry[1]?.entry) &&
						(sheet.ancestry.length < 2 ||
							(daggerheart.catalogEntry(catalog, "ancestry", refOf(row))
								?.features.length ?? 0) >= 2),
				),
				(ref) => ancestry(0, ref),
			)}
			{sheet.ancestry[0] &&
				pick(
					"第二血统（可选）",
					sheet.ancestry[1]?.entry,
					rows("ancestry").filter((row) => {
						const ref = refOf(row);
						return (
							!daggerheart.sameReference(ref, sheet.ancestry[0]?.entry) &&
							(daggerheart.catalogEntry(catalog, "ancestry", ref)?.features
								.length ?? 0) >= 2 &&
							(daggerheart.catalogEntry(
								catalog,
								"ancestry",
								sheet.ancestry[0]?.entry,
							)?.features.length ?? 0) >= 2
						);
					}),
					(ref) => ancestry(1, ref),
					() => ancestry(1),
				)}
			{sheet.ancestry.length === 2 && (
				<Choice
					label="混合血统特性"
					value={String(
						daggerheart.catalogEntry(
							catalog,
							"ancestry",
							sheet.ancestry[0]?.entry,
						)?.features[0]?.id === sheet.ancestry[0]?.featureId
							? 0
							: 1,
					)}
					options={[0, 1].flatMap((first) => {
						const features = sheet.ancestry.map(
							({ entry }, index) =>
								daggerheart.catalogEntry(catalog, "ancestry", entry)?.features[
									index === 0 ? first : 1 - first
								],
						);
						return features.every(Boolean)
							? [
									{
										value: String(first),
										label: features.map((feature) => feature?.name).join(" + "),
									},
								]
							: [];
					})}
					onChange={(value) =>
						update({
							ancestry: sheet.ancestry.map(({ entry }, index) => ({
								entry,
								featureId: daggerheart.catalogEntry(catalog, "ancestry", entry)!
									.features[index === 0 ? Number(value) : 1 - Number(value)]!
									.id,
							})),
						})
					}
				/>
			)}
		</div>,
		pick("社群", sheet.community, rows("community"), (ref) =>
			change("community", ref),
		),
		<div className="space-y-2">
			<p>将 +2、+1、+1、0、0、−1 分配给六项特质。</p>
			<div className="grid grid-cols-2 gap-3 md:grid-cols-3">
				{daggerheart.TRAITS.map((trait) => (
					<Choice
						key={trait}
						label={traitLabel(trait)}
						value={String(sheet.traits[trait])}
						options={[2, 1, 0, -1].map((value) => ({
							value: String(value),
							label: value > 0 ? `+${value}` : String(value),
						}))}
						onChange={(value) =>
							update({ traits: { ...sheet.traits, [trait]: Number(value) } })
						}
					/>
				))}
			</div>
		</div>,
		<div className="grid gap-3 md:grid-cols-2">
			{pick(
				"主武器",
				sheet.primaryWeapon,
				rows("weapon").filter((row) => {
					const weapon = daggerheart.catalogEntry(
						catalog,
						"weapon",
						refOf(row),
					);
					return weapon?.tier === 1 && weapon.slot === "primary";
				}),
				(ref) => update({ primaryWeapon: ref, secondaryWeapon: null }),
			)}
			{primary?.burden === "one-handed" &&
				pick(
					"副武器（可选）",
					sheet.secondaryWeapon,
					rows("weapon").filter((row) => {
						const weapon = daggerheart.catalogEntry(
							catalog,
							"weapon",
							refOf(row),
						);
						return (
							weapon?.tier === 1 &&
							weapon.slot === "secondary" &&
							weapon.burden === "one-handed"
						);
					}),
					(ref) => change("secondaryWeapon", ref),
					() => change("secondaryWeapon", null),
				)}
			{pick(
				"护甲",
				sheet.armor,
				rows("armor").filter(
					(row) =>
						daggerheart.catalogEntry(catalog, "armor", refOf(row))?.tier === 1,
				),
				(ref) => change("armor", ref),
			)}
		</div>,
		<div className="space-y-3">
			{profession?.backgroundQuestions.map((question, i) => (
				<label key={i} className="block space-y-1">
					<span>{question}</span>
					<Textarea
						value={sheet.backgroundAnswers[i] ?? ""}
						onChange={(event) =>
							update({
								backgroundAnswers: profession.backgroundQuestions.map(
									(_, index) =>
										index === i
											? event.target.value
											: (sheet.backgroundAnswers[index] ?? ""),
								),
							})
						}
					/>
				</label>
			))}
			<label className="block space-y-1">
				<span>角色背景</span>
				<Textarea
					value={props.background ?? ""}
					onChange={(event) => props.onBackgroundChange?.(event.target.value)}
				/>
			</label>
		</div>,
		<div className="grid gap-3 md:grid-cols-2">
			{[1, 2].map((number) => {
				const id = `starting-${number}`;
				return (
					<label key={id} className="block space-y-1">
						<span>经历 {number}（+2）</span>
						<Input
							value={sheet.experiences.find((exp) => exp.id === id)?.name ?? ""}
							onChange={(event) => {
								const name = event.target.value;
								update({
									experiences: [
										...sheet.experiences.filter((exp) => exp.id !== id),
										...(name.trim() ? [{ id, name, modifier: 2 }] : []),
									],
								});
							}}
						/>
					</label>
				);
			})}
		</div>,
		<div className="grid gap-3 md:grid-cols-2">
			{(sheet.domainCards.loadout.length === 0 ? [0] : [0, 1]).map((i) => (
				<div key={i}>
					{pick(
						`领域卡 ${i + 1}`,
						sheet.domainCards.loadout[i],
						rows("domainCard").filter((row) => {
							const ref = refOf(row);
							const data = daggerheart.catalogEntry(catalog, "domainCard", ref);
							return (
								data?.level === 1 &&
								profession?.domains.some((domain) =>
									daggerheart.sameReference(domain, data.domain),
								) &&
								!daggerheart.sameReference(
									ref,
									sheet.domainCards.loadout[1 - i],
								)
							);
						}),
						(ref) => {
							const loadout = [...sheet.domainCards.loadout];
							loadout[i] = ref;
							update({ domainCards: { loadout, vault: [] } });
						},
					)}
				</div>
			))}
		</div>,
		<div className="space-y-3">
			{profession?.connectionQuestions.map((question, i) => (
				<label key={i} className="block space-y-1">
					<span>{question}</span>
					<Textarea
						value={sheet.connections[i]?.answer ?? ""}
						onChange={(event) =>
							update({
								connections: profession.connectionQuestions.map(
									(text, index) => ({
										question: text,
										answer:
											index === i
												? event.target.value
												: (sheet.connections[index]?.answer ?? ""),
									}),
								),
							})
						}
					/>
				</label>
			))}
		</div>,
	];
	const stepInvalid =
		errors.includes(daggerheart.creationSteps[step]!) ||
		(step === 6 && props.backgroundRequired && !props.background?.trim());
	return (
		<div className="space-y-4">
			{props.identityHeaderSlot}
			<label className="block space-y-1">
				<span>{t("daggerheart.sheet.name")}</span>
				<Input
					value={props.characterName ?? ""}
					onChange={(event) =>
						props.onCharacterNameChange?.(event.target.value)
					}
				/>
			</label>
			{failed ? (
				<p role="alert">内容包加载失败。</p>
			) : !entries ? (
				<p role="status">正在载入角色选项…</p>
			) : rows("class").length === 0 ? (
				<p>
					当前没有启用的匕首之心内容包。{" "}
					{role === "admin" ? (
						<Link to="/admin/content-packs" className="underline">
							前往安装
						</Link>
					) : role === "gm" ? (
						<Link to="/admin/content-packs" className="underline">
							查看安装入口（需管理员权限）
						</Link>
					) : (
						"请联系管理员安装。"
					)}
				</p>
			) : (
				<>
					<div className="flex flex-wrap gap-2">
						{stepNames.map((name, i) => (
							<Button
								key={name}
								type="button"
								size="sm"
								variant={i === step ? "filled" : "outline"}
								aria-current={i === step ? "step" : undefined}
								onClick={() => setStep(i)}
							>
								{name}
							</Button>
						))}
					</div>
					<section className="space-y-3 rounded-xl bg-md-surface-container-low p-4">
						<h2 className="text-title-large">{stepNames[step]}</h2>
						{choices[step]}
						{stepInvalid && (
							<p className="text-body-small text-md-on-surface-variant">
								请完成本步选项。
							</p>
						)}
					</section>
					<DaggerheartSheetViewer
						sheet={{
							...sheet,
							...daggerheart.deriveStartingStats(sheet, catalog),
						}}
						background=""
					/>
					<p>起始希望 2 / 6</p>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							variant="outline"
							disabled={step === 0}
							onClick={() => setStep(step - 1)}
						>
							上一步
						</Button>
						{step < stepNames.length - 1 && (
							<Button
								type="button"
								disabled={stepInvalid}
								onClick={() => setStep(step + 1)}
							>
								下一步
							</Button>
						)}
						{step === stepNames.length - 1 && (
							<Button
								type="button"
								disabled={!valid || props.submitPending}
								onClick={props.onSubmitAction}
							>
								{props.submitLabel ?? t("common.save")}
							</Button>
						)}
					</div>
				</>
			)}
			{props.children}
		</div>
	);
}

export function DaggerheartCreationEditor(props: RuleCreationEditorProps) {
	return props.guidedCreation ? (
		<GuidedCreation {...props} />
	) : (
		<DaggerheartProfileEditor {...props} />
	);
}
