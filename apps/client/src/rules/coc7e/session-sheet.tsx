import { coc7e } from "@cogm/shared";
import { Brain, Dices, Search, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "@/i18n";
import type { RuleSessionSheetProps } from "../types";
import { Coc7eAttackLauncher } from "./attack-launcher";
import { CocSanitySection } from "./sanity-panel";
import { CocSpellSection } from "./spell-panel";
import {
	cocAttributeEntries,
	cocAttributeKeys,
	cocOverview,
	deriveStats,
	parseCocSheet,
	parseCocState,
	sheetSections,
	skillKeysFor,
	skillValue,
	statusLabels,
} from "./sheet-data";

export function CocSessionSheet({
	target,
	characters,
	isGm,
	search,
	onSearchChange,
	canPerform,
	onPerform,
}: RuleSessionSheetProps) {
	const sheet = parseCocSheet(target.sheet);
	const state = parseCocState(target.state);
	const [activeTab, setActiveTab] = useState("stats");
	const derived = sheet ? deriveStats(sheet) : null;
	const overview = sheet ? cocOverview(sheet, true) : [];
	const sections = sheet ? sheetSections(sheet) : [];
	const activeSanityFlow = state?.sanity?.activeFlow ?? null;
	const pendingSpellCount =
		state?.spellState?.history.filter((entry) => entry.status === "pending")
			.length ?? 0;
	const hasSpellsTab =
		Boolean(state) &&
		Boolean(
			(sheet?.spells.length ?? 0) > 0 ||
				(state?.spellState?.history.length ?? 0) > 0,
		);
	const skillKeys = useMemo(
		() => skillKeysFor(target).filter((key) => !cocAttributeKeys.includes(key)),
		[target],
	);
	const visibleSkills = skillKeys.filter((key) => {
		const keyword = search.trim().toLowerCase();
		if (!keyword) {
			return true;
		}
		return (
			key.toLowerCase().includes(keyword) ||
			coc7e.coc7eSkillLabel(key).toLowerCase().includes(keyword)
		);
	});
	if (!sheet || !derived)
		return (
			<p className="text-foreground-tertiary text-body-medium">
				{t("sheet.empty")}
			</p>
		);
	return (
		<>
			<div className="flex flex-wrap items-center gap-2">
				{overview.map(({ label, value }, index) => (
					<Badge
						key={label}
						variant="soft"
						tone={index === 0 && sheet.occupation.name ? "accent" : "default"}
						size="sm"
					>
						{value}
					</Badge>
				))}
				{target.kind === "npc" ? (
					<Badge variant="soft" tone="default" size="sm">
						{t("common.npc")}
					</Badge>
				) : null}
			</div>
			{state ? (
				<div className="flex flex-col gap-2">
					<div className="grid grid-cols-3 gap-2 text-center text-label-medium">
						<div className="bg-md-error-container text-md-on-error-container rounded-lg py-1.5">
							HP {state.hp}/{state.maxHp}
						</div>
						<div className="bg-md-secondary-container text-md-on-secondary-container rounded-lg py-1.5">
							MP {state.mp}/{state.maxMp}
						</div>
						<div className="bg-md-tertiary-container text-md-on-tertiary-container rounded-lg py-1.5">
							SAN {state.san}/{state.maxSan}
						</div>
					</div>
					{activeSanityFlow ? (
						<Button
							type="button"
							variant="dangerSoft"
							size="sm"
							className="h-9 w-full justify-between gap-2 px-3"
							onClick={() => setActiveTab("sanity")}
						>
							<span className="flex min-w-0 items-center gap-1.5 truncate">
								<Brain className="size-4 shrink-0" />
								<span className="truncate">
									{activeSanityFlow.phase === "pending_int"
										? t("coc7e.sanity.pendingIntTitle")
										: activeSanityFlow.phase === "bout_active"
											? t("coc7e.sanity.boutActiveTitle")
											: t("coc7e.sanity.madnessPendingTitle")}
								</span>
							</span>
							<Badge variant="soft" tone="danger" size="sm">
								{t("coc7e.sanity.tabLabel")}
							</Badge>
						</Button>
					) : null}
				</div>
			) : null}
			<Button
				type="button"
				variant="tertiary"
				className="bg-md-surface-container flex h-auto w-full items-stretch justify-between gap-4 px-4 py-3 text-left"
				disabled={!canPerform}
				onClick={() => onPerform("luck", undefined, t("coc7e.sheet.luckCheck"))}
			>
				<span className="flex flex-col gap-0.5">
					<span className="text-foreground-secondary text-label-small tracking-[0.14em]">
						{t("coc7e.sheet.luck")}
					</span>
					<span className="text-title-large-emph text-foreground font-serif tabular-nums">
						{canPerform ? (state?.luck ?? derived.luck) : derived.luck}
					</span>
					<span className="text-foreground-tertiary text-label-small">
						{canPerform ? t("coc7e.sheet.currentLuck") : t("coc7e.sheet.initialLuck")}
					</span>
				</span>
				<span className="grid grid-cols-2 gap-2 self-center text-right">
					<span className="flex flex-col">
						<span className="text-foreground-tertiary text-label-small">
							{t("sheet.halfValue")}
						</span>
						<span className="text-foreground text-title-medium-emph tabular-nums">
							{Math.floor(
								(canPerform ? (state?.luck ?? derived.luck) : derived.luck) / 2,
							)}
						</span>
					</span>
					<span className="flex flex-col">
						<span className="text-foreground-tertiary text-label-small">
							{t("sheet.fifthValue")}
						</span>
						<span className="text-foreground text-title-medium-emph tabular-nums">
							{Math.floor(
								(canPerform ? (state?.luck ?? derived.luck) : derived.luck) / 5,
							)}
						</span>
					</span>
				</span>
			</Button>
			<Tabs value={activeTab} onValueChange={setActiveTab} className="gap-3">
				<TabsList data-wrap="true" className="flex w-full flex-wrap justify-start gap-1 rounded-3xl">
					<TabsTrigger value="stats">{t("sheet.statsTab")}</TabsTrigger>
					{canPerform ? (
						<TabsTrigger value="combat">{t("coc7e.combat.attackTab")}</TabsTrigger>
					) : null}
					{state ? (
						<TabsTrigger value="sanity" className="gap-1.5">
							<Brain className="size-3.5" aria-hidden="true" />
							<span>{t("coc7e.sanity.tabLabel")}</span>
							{activeSanityFlow ? (
								<Badge variant="soft" tone="danger" size="sm">
									{activeSanityFlow.phase === "pending_int"
										? t("coc7e.sanity.pendingIntBadge")
										: t("coc7e.sanity.pendingBadgeShort")}
								</Badge>
							) : null}
						</TabsTrigger>
					) : null}
					{hasSpellsTab ? (
						<TabsTrigger value="spells" className="gap-1.5">
							<Sparkles className="size-3.5" aria-hidden="true" />
							<span>{t("coc7e.spell.tabLabel")}</span>
							{pendingSpellCount > 0 ? (
								<Badge variant="soft" tone="warning" size="sm">
									{pendingSpellCount}
								</Badge>
							) : sheet.spells.length > 0 ? (
								<Badge variant="soft" tone="default" size="sm">
									{sheet.spells.length}
								</Badge>
							) : null}
						</TabsTrigger>
					) : null}
					<TabsTrigger value="records">{t("sheet.recordsTab")}</TabsTrigger>
				</TabsList>
				<TabsContent value="stats" className="flex flex-col gap-3">
					<div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-md-surface-container-high sm:grid-cols-3">
						{[
							[t("coc7e.sheet.maxHp"), derived.hp.max],
							[t("sheet.maxMp"), derived.mp.max],
							[t("coc7e.sheet.initialSan"), derived.san.current],
							[t("coc7e.sheet.maxSan"), derived.san.max],
							[t("sheet.mov"), derived.mov],
							[t("sheet.damageBonus"), derived.damageBonus ?? "—"],
							[t("sheet.build"), derived.build ?? "—"],
							[t("sheet.majorWound"), derived.majorWound ?? "—"],
						].map(([label, value]) => (
							<div
								key={String(label)}
								className="flex items-baseline justify-between gap-2 bg-md-surface-container px-3 py-2"
							>
								<span className="text-foreground-secondary text-label-small">
									{label}
								</span>
								<span className="text-label-large-emph text-foreground tabular-nums">
									{value}
								</span>
							</div>
						))}
					</div>
					<ul className="grid grid-cols-2 gap-x-4 sm:grid-cols-3">
						{cocAttributeEntries(sheet).map(({ key, label, value }) => (
							<CheckRow
								key={key}
								label={label}
								value={value}
								onPerform={canPerform ? () => onPerform(key) : undefined}
							/>
						))}
					</ul>
					<div className="flex items-center gap-2">
						<InputGroup className="h-9">
							<InputGroupAddon>
								<Search />
							</InputGroupAddon>
							<InputGroupInput
								value={search}
								aria-label={t("sheet.searchSkills")}
								placeholder={t("sheet.searchSkills")}
								onChange={(event) => onSearchChange(event.target.value)}
							/>
						</InputGroup>
					</div>
					<ul className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
						{visibleSkills.map((key) => {
							const value = skillValue(target, key);
							return (
								<CheckRow
									key={key}
									label={coc7e.coc7eSkillLabel(key)}
									value={value}
									onPerform={
										canPerform && value !== null
											? () => onPerform(key)
											: undefined
									}
								/>
							);
						})}
					</ul>
					{visibleSkills.length === 0 ? (
						<p className="text-label-medium text-md-on-surface-variant">
							{t("sheet.noMatchingSkills")}
						</p>
					) : null}
					{state && state.growthMarks.length > 0 ? (
						<p className="text-foreground-tertiary text-label-small select-text">
							{t("coc7e.sheet.growthMarks", {
								marks: state.growthMarks
									.map((key) => coc7e.coc7eSkillLabel(key))
									.join(t("common.listSeparator")),
							})}
						</p>
					) : null}
					{state && state.statuses.length > 0 ? (
						<p className="text-warning text-label-small select-text">
							{statusLabels(state.statuses).join(t("common.listSeparator"))}
						</p>
					) : null}
				</TabsContent>
				{canPerform ? (
					<TabsContent value="combat" className="flex flex-col gap-3">
						<Coc7eAttackLauncher
							attacker={target}
							characters={characters}
							isGm={isGm}
							disabled={!canPerform}
						/>
					</TabsContent>
				) : null}
				{state ? (
					<TabsContent value="sanity" className="flex flex-col gap-3">
						<CocSanitySection
							characterId={target.characterId}
							state={state}
							mode="player"
							canPerform={canPerform}
						/>
					</TabsContent>
				) : null}
				{state && hasSpellsTab ? (
					<TabsContent value="spells" className="flex flex-col gap-3">
						<CocSpellSection
							characterId={target.characterId}
							sheet={sheet}
							state={state}
							mode="player"
							canPerform={canPerform}
						/>
					</TabsContent>
				) : null}
				<TabsContent value="records" className="flex flex-col gap-4">
					{sections.length === 0 ? (
						<p className="text-foreground-tertiary text-body-medium">
							{t("sheet.publicSummaryOnly")}
						</p>
					) : (
						sections.map((section) => (
							<section key={section.id} className="flex flex-col gap-2">
								<h3 className="text-foreground text-title-medium-emph">
									{section.title}
								</h3>
								{section.rows.length > 0 ? (
									<div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
										{section.rows.map((row) => (
											<div
												key={row.label}
												className="rounded-xl bg-md-surface-container px-3 py-2"
											>
												<span className="text-foreground-secondary text-label-small">
													{row.label}
												</span>
												<p className="text-foreground text-body-medium select-text">
													{row.value}
												</p>
											</div>
										))}
									</div>
								) : null}
								{section.items.length > 0 ? (
									<div className="flex flex-col gap-2">
										{section.items.map((item) => (
											<div
												key={`${section.id}-${item.name}-${item.lines.join("\u0000")}`}
												className="rounded-xl bg-md-surface-container px-3 py-2"
											>
												<p className="text-foreground text-label-large-emph select-text">
													{item.name}
												</p>
												{item.lines.map((line) => (
													<p
														key={`${item.name}-${line}`}
														className="text-foreground-secondary whitespace-pre-wrap text-body-small select-text"
													>
														{line}
													</p>
												))}
											</div>
										))}
									</div>
								) : null}
							</section>
						))
					)}
				</TabsContent>
			</Tabs>
		</>
	);
}

function CheckRow({
	label,
	value,
	onPerform,
}: {
	label: string;
	value: number | null;
	onPerform?: () => void;
}) {
	const rowClass =
		"flex min-h-8 w-full items-center gap-2 px-1 py-1.5 text-left text-body-medium";
	const cells = (
		<>
			<span className="min-w-0 flex-1">{label}</span>
			{onPerform ? (
				<Dices
					className="size-3.5 text-md-on-surface-variant"
					aria-hidden="true"
				/>
			) : null}
			<span className="min-w-7 text-right font-mono font-semibold tabular-nums">
				{value ?? "—"}
			</span>
		</>
	);
	return (
		<li className="min-w-0 border-b border-md-outline-variant/50">
			{onPerform ? (
				<button
					type="button"
					className={`${rowClass} rounded-sm hover:bg-md-surface-container-high focus-visible:outline-2 focus-visible:outline-md-primary`}
					onClick={onPerform}
					aria-label={t("dice.checkSkill", { skill: label }) + ` · ${value}`}
				>
					{cells}
				</button>
			) : (
				<div className={rowClass}>{cells}</div>
			)}
		</li>
	);
}
