import { daggerheart as dh, type ContentEntryDto } from "@cogm/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Choice, refKey, refOf, useDaggerheartCatalog } from "./catalog";
import { t } from "@/i18n";

type Sheet = dh.CharacterSheet;
type Kind = dh.Advancement["kind"];
type Draft = {
	tier: dh.AdvancementTier;
	kind?: Kind;
	first?: string;
	second?: string;
	third?: string;
};

const names: Record<Kind, string> = {
	traits: "两项未标记特质 +1",
	hp: "生命槽 +1",
	stress: "压力槽 +1",
	experiences: "两项经历 +1",
	evasion: "闪避 +1",
	domainCard: "额外领域卡",
	subclass: "子职进阶",
	proficiency: "熟练 +1（两次额度）",
	multiclass: "兼职（两次额度）",
};
const kinds = Object.keys(names) as Kind[];

function optionFrom(
	draft: Draft,
	catalog: Map<string, ContentEntryDto>,
): dh.Advancement | null {
	const { tier, kind, first, second, third } = draft;
	const resolve = (key?: string) =>
		key && catalog.get(key) ? refOf(catalog.get(key)!) : undefined;
	const parsed = dh.Advancement.safeParse(
		kind === "traits"
			? { tier, kind, traits: [first, second] }
			: kind === "experiences"
				? { tier, kind, experienceIds: [first, second] }
				: kind === "domainCard"
					? { tier, kind, card: resolve(first) }
					: kind === "multiclass"
						? {
								tier,
								kind,
								class: resolve(first),
								subclass: resolve(second),
								domain: resolve(third),
							}
						: { tier, kind },
	);
	return parsed.success ? parsed.data : null;
}

export function DaggerheartAdvancement({
	sheet,
	onChange,
}: {
	sheet: Sheet;
	onChange: (sheet: Sheet) => void;
}) {
	const [open, setOpen] = useState(false);
	const latest = sheet.advancementHistory.at(-1);
	return (
		<section className="space-y-3 rounded-xl bg-md-surface-container-low p-4">
			<h2 className="text-title-large">人物升级</h2>
			{sheet.advancementRequest ? (
				<div className="space-y-2">
					<p role="status">
						{sheet.advancementRequest.action === "advance"
							? `已准备升至 ${sheet.level + 1} 级。`
							: `已准备撤销 ${sheet.level} 级的升级。`}{" "}
						保存角色卡后生效。
					</p>
					<Button
						type="button"
						variant="outline"
						onClick={() => {
							const { advancementRequest: _request, ...current } = sheet;
							onChange(current);
						}}
					>
						取消待保存的变更
					</Button>
				</div>
			) : (
				<>
					<div className="flex flex-wrap gap-2">
						{sheet.class && sheet.level < 10 && (
							<Button
								type="button"
								variant="outline"
								aria-expanded={open}
								onClick={() => setOpen((value) => !value)}
							>
								{open ? "收起升级选项" : `升至 ${sheet.level + 1} 级`}
							</Button>
						)}
						{latest?.level === sheet.level && (
							<Button
								type="button"
								variant="outline"
								onClick={() =>
									onChange({
										...sheet,
										advancementRequest: {
											action: "undo",
											fromLevel: sheet.level,
										},
									})
								}
							>
								撤销最近升级
							</Button>
						)}
					</div>
					{open && (
						<AdvancementForm
							sheet={sheet}
							onReady={(advancementRequest) => {
								onChange({ ...sheet, advancementRequest });
								setOpen(false);
							}}
						/>
					)}
				</>
			)}
			{sheet.advancementHistory.length > 0 && (
				<ol className="space-y-1 text-body-small">
					{sheet.advancementHistory.map((record) => (
						<li key={record.level}>
							{record.level} 级 ·{" "}
							{record.choices.map((choice) => names[choice.kind]).join("、")}
						</li>
					))}
				</ol>
			)}
		</section>
	);
}

function AdvancementForm({
	sheet,
	onReady,
}: {
	sheet: Sheet;
	onReady: (request: dh.AdvancementRequest) => void;
}) {
	const { entries, catalog, failed } = useDaggerheartCatalog();
	const level = sheet.level + 1;
	const tier = dh.tierForLevel(level) as dh.AdvancementTier;
	const [drafts, setDrafts] = useState<Draft[]>([{ tier }, { tier }]);
	const [experience, setExperience] = useState("");
	const [cardKey, setCardKey] = useState("");
	const [destination, setDestination] = useState("auto");
	const [exchangeFrom, setExchangeFrom] = useState("none");
	const [exchangeTo, setExchangeTo] = useState("");
	const patch = (index: number, draft: Draft) =>
		setDrafts((previous) =>
			previous.map((row, i) => (i === index ? draft : row)),
		);
	const active = drafts.slice(
		0,
		drafts[0]?.kind && dh.advancementCost(drafts[0].kind) === 2 ? 1 : 2,
	);
	const choices = active.map((draft) => optionFrom(draft, catalog));
	const rows = (type: string) =>
		entries?.filter((row) => row.type === type) ?? [];
	const rowOptions = (items: ContentEntryDto[]) =>
		items.map((row) => ({ value: dh.creationKey(row), label: row.name }));
	const fromKey = (key?: string) =>
		key && catalog.get(key) ? refOf(catalog.get(key)!) : undefined;
	const multiclass = choices.find((choice) => choice?.kind === "multiclass");
	const nextSheet = multiclass
		? {
				...sheet,
				multiclass: {
					class: multiclass.class,
					subclass: multiclass.subclass,
					domain: multiclass.domain,
				},
			}
		: sheet;
	const ownedCards = [
		...sheet.domainCards.loadout,
		...sheet.domainCards.vault,
	];
	const legalCards = (ceiling = 10, sheetForCard = nextSheet) =>
		rows("domainCard").filter(
			(row) =>
				(dh.catalogEntry(catalog, "domainCard", refOf(row))?.level ??
					Infinity) <= ceiling &&
				dh.legalAdvancementCard(catalog, sheetForCard, refOf(row), level) &&
				!ownedCards.some((ref) => dh.sameReference(ref, refOf(row))),
		);
	const milestone = dh.isTierAchievement(level);
	const request = dh.AdvancementRequest.safeParse({
		action: "advance",
		fromLevel: sheet.level,
		choices,
		card: fromKey(cardKey),
		...(destination !== "auto" ? { destination } : {}),
		...(milestone ? { experience } : {}),
		...(exchangeFrom !== "none"
			? { exchange: { remove: exchangeFrom, card: fromKey(exchangeTo) } }
			: {}),
	});
	let preview: Sheet | undefined;
	let error: string | undefined;
	if (request.success) {
		try {
			preview = dh.applyAdvancement(sheet, request.data, catalog);
		} catch (reason) {
			error = reason instanceof Error ? reason.message : String(reason);
		}
	}
	if (failed) return <p role="alert">升级内容包加载失败。</p>;
	if (!entries) return <p role="status">正在载入升级选项…</p>;
	return (
		<div className="space-y-4">
			<p>升至 {level} 级 · 所有伤害阈值 +1，并获得一张领域卡。</p>
			{milestone && (
				<label className="block space-y-1">
					<span>阶段成就 · 熟练 +1，新经历（+2）</span>
					<Input
						value={experience}
						onChange={(event) => setExperience(event.target.value)}
					/>
				</label>
			)}
			{active.map((draft, i) => {
				const earlier = choices
					.slice(0, i)
					.filter((item): item is dh.Advancement => item !== null);
				const legalKinds = kinds.filter(
					(kind) =>
						dh.availableAdvancement(sheet, draft.tier, kind, earlier) &&
						(i === 0 || dh.advancementCost(kind) === 1),
				);
				const marked = [
					...dh.markedTraitsForLevel(sheet),
					...earlier.flatMap((choice) =>
						choice.kind === "traits" ? choice.traits : [],
					),
				];
				const traitOptions = dh.TRAITS.filter(
					(trait) => !marked.includes(trait),
				).map((trait) => ({
					value: trait,
					label: t(`daggerheart.trait.${trait}`),
				}));
				const experienceOptions = [
					...sheet.experiences,
					...(experience.trim()
						? [
								{
									id: dh.advancementExperienceId(level),
									name: experience.trim(),
								},
							]
						: []),
				].map((item) => ({ value: item.id, label: item.name }));
				const secondClass = fromKey(draft.first);
				const profession = dh.catalogEntry(catalog, "class", secondClass);
				const pair =
					draft.kind === "traits"
						? traitOptions
						: draft.kind === "experiences"
							? experienceOptions
							: null;
				return (
					<fieldset
						key={i}
						className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
					>
						<legend className="px-1">进阶 {i + 1}</legend>
						<Choice
							label="进阶槽所属阶段"
							value={String(draft.tier)}
							options={dh.advancementTiers
								.filter((option) => option <= tier)
								.map((value) => ({
									value: String(value),
									label: `阶段 ${value}`,
								}))}
							onChange={(value) =>
								patch(i, { tier: Number(value) as dh.AdvancementTier })
							}
						/>
						<Choice
							label="进阶选项"
							value={draft.kind}
							options={legalKinds.map((value) => ({
								value,
								label: names[value],
							}))}
							onChange={(value) =>
								patch(i, { tier: draft.tier, kind: value as Kind })
							}
						/>
						{pair && (
							<>
								<Choice
									label={
										draft.kind === "traits" ? "第一项特质" : "第一项经历"
									}
									value={draft.first}
									options={pair.filter((item) => item.value !== draft.second)}
									onChange={(first) => patch(i, { ...draft, first })}
								/>
								<Choice
									label={
										draft.kind === "traits" ? "第二项特质" : "第二项经历"
									}
									value={draft.second}
									options={pair.filter((item) => item.value !== draft.first)}
									onChange={(second) => patch(i, { ...draft, second })}
								/>
							</>
						)}
						{draft.kind === "domainCard" && (
							<Choice
								label="额外领域卡"
								value={draft.first}
								options={rowOptions(
									legalCards(
										draft.tier === 2 ? 4 : draft.tier === 3 ? 7 : 10,
										sheet,
									),
								)}
								onChange={(first) => patch(i, { ...draft, first })}
							/>
						)}
						{draft.kind === "multiclass" && (
							<>
								<Choice
									label="第二职业"
									value={draft.first}
									options={rowOptions(
										rows("class").filter(
											(row) => !dh.sameReference(refOf(row), sheet.class),
										),
									)}
									onChange={(first) =>
										patch(i, { tier: draft.tier, kind: "multiclass", first })
									}
								/>
								<Choice
									label="兼职子职基础卡"
									value={draft.second}
									options={rowOptions(
										rows("subclass").filter((row) => {
											const sub = dh.catalogEntry(
												catalog,
												"subclass",
												refOf(row),
											);
											return (
												sub?.foundation.length &&
												dh.sameReference(sub.class, secondClass)
											);
										}),
									)}
									onChange={(second) => patch(i, { ...draft, second })}
								/>
								<Choice
									label="兼职领域"
									value={draft.third}
									options={rowOptions(
										rows("domain").filter((row) =>
											profession?.domains.some((ref) =>
												dh.sameReference(ref, refOf(row)),
											),
										),
									)}
									onChange={(third) => patch(i, { ...draft, third })}
								/>
							</>
						)}
					</fieldset>
				);
			})}
			<Choice
				label="本级领域卡"
				value={cardKey}
				options={rowOptions(
					legalCards().filter(
						(row) =>
							!choices.some(
								(choice) =>
									choice?.kind === "domainCard" &&
									dh.sameReference(choice.card, refOf(row)),
							),
					),
				)}
				onChange={setCardKey}
			/>
			<Choice
				label="本级领域卡去向"
				value={destination}
				options={[
					{ value: "auto", label: "装备栏满时放入牌库" },
					{ value: "vault", label: "放入牌库" },
					...(sheet.domainCards.loadout.length < 5
						? [{ value: "loadout", label: "放入装备栏" }]
						: []),
				]}
				onChange={setDestination}
			/>
			<Choice
				label="置换已拥有的领域卡（可选）"
				value={exchangeFrom}
				options={[
					{ value: "none", label: "保留已拥有的领域卡" },
					...ownedCards.flatMap((ref) => {
						const key = refKey(ref);
						const entry = key ? catalog.get(key) : undefined;
						return entry
							? [{ value: dh.domainCardKey(ref), label: entry.name }]
							: [];
					}),
				]}
				onChange={(value) => {
					setExchangeFrom(value);
					setExchangeTo("");
				}}
			/>
			{exchangeFrom !== "none" && (
				<Choice
					label="置换后的领域卡"
					value={exchangeTo}
					options={rowOptions(
						legalCards(
							dh.catalogEntry(
								catalog,
								"domainCard",
								ownedCards.find(
									(ref) => dh.domainCardKey(ref) === exchangeFrom,
								),
							)?.level ?? 0,
						),
					)}
					onChange={setExchangeTo}
				/>
			)}
			{error && <p role="alert">{error}</p>}
			{preview && (
				<p>
					生命 {preview.hpSlots} · 压力 {preview.stressSlots} · 闪避{" "}
					{preview.evasion} · 熟练 {preview.proficiency}
				</p>
			)}
			<Button
				type="button"
				disabled={!request.success || !preview}
				onClick={() => {
					if (request.success && preview) onReady(request.data);
				}}
			>
				确认升级选项
			</Button>
		</div>
	);
}
