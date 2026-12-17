import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import { Crosshair, EyeOff, RotateCw, Swords } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useActiveMapSession } from "@/features/map/active-session";
import {
	useEngineTargets,
	useTokenDocsVersion,
} from "@/features/map/map-session";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { parseCocSheet, parseCocState, skillValue } from "./sheet-data";

const UNARMED_VALUE = "__unarmed__";
const NO_TARGET_VALUE = "__none__";
const MODIFIERS = ["-2", "-1", "0", "1", "2"] as const;
type ModifierValue = (typeof MODIFIERS)[number];

const FIRE_MODES: readonly coc7e.Coc7eFireMode[] = [
	"single",
	"multi_shot",
	"burst",
	"full_auto",
	"thrown",
];

const RANGE_BANDS: readonly coc7e.Coc7eRangeBand[] = [
	"unspecified",
	"point_blank",
	"normal",
	"long",
	"extreme",
];

export interface Coc7eAttackLauncherProps {
	attacker: SnapshotCharacter | null;
	characters: readonly SnapshotCharacter[];
	isGm: boolean;
	disabled?: boolean;
	allowAttackerSelect?: boolean;
	onSelectAttacker?: (characterId: string) => void;
	initialWeaponIndex?: number | null;
	initialMode?: coc7e.Coc7eAttackMode;
	onSubmitted?: () => void;
}

export function resolveMapTargetCharacterIds(
	mapSession: ReturnType<typeof useActiveMapSession>,
	targetTokenIds: readonly string[],
	characters: readonly SnapshotCharacter[],
	excludeCharacterId: string | null,
): string[] {
	if (!mapSession || targetTokenIds.length === 0) return [];
	const docs = mapSession.store.getDocs("tokens");
	const byTokenId = new Map(docs.map((doc) => [doc.id, doc]));
	const validCharacterIds = new Set(characters.map((c) => c.characterId));
	const resolved: string[] = [];
	const seen = new Set<string>();
	for (const tokenId of targetTokenIds) {
		const doc = byTokenId.get(tokenId);
		const charId = doc?.characterId ?? null;
		if (
			!charId ||
			charId === excludeCharacterId ||
			!validCharacterIds.has(charId) ||
			seen.has(charId)
		) {
			continue;
		}
		seen.add(charId);
		resolved.push(charId);
	}
	return resolved;
}

function pickPreferredWeaponChoice(
	weapons: readonly coc7e.Coc7eWeapon[],
	mode: coc7e.Coc7eAttackMode,
): string {
	if (weapons.length === 0) return UNARMED_VALUE;
	if (mode === "ranged") {
		const idx = weapons.findIndex((w) => {
			const caps = coc7e.coc7eWeaponCapabilities(w);
			return caps.category === "ranged" || caps.category === "thrown" || caps.category === "custom";
		});
		return idx >= 0 ? String(idx) : "0";
	}
	const meleeIdx = weapons.findIndex(
		(w) => coc7e.coc7eWeaponCapabilities(w).allowMelee,
	);
	return meleeIdx >= 0 ? String(meleeIdx) : UNARMED_VALUE;
}

export function Coc7eAttackLauncher({
	attacker,
	characters,
	isGm,
	disabled = false,
	allowAttackerSelect = false,
	onSelectAttacker,
	initialWeaponIndex = null,
	initialMode = "melee",
	onSubmitted,
}: Coc7eAttackLauncherProps) {
	const mapSession = useActiveMapSession();
	const targetTokenIds = useEngineTargets(mapSession);
	const tokenDocsVersion = useTokenDocsVersion(mapSession);

	const sheet = attacker ? parseCocSheet(attacker.sheet) : null;
	const state = attacker ? parseCocState(attacker.state) : null;
	const weapons = sheet?.weapons ?? [];

	const [mode, setMode] = useState<coc7e.Coc7eAttackMode>(initialMode);
	const [weaponChoice, setWeaponChoice] = useState<string>(() =>
		initialWeaponIndex !== null && initialWeaponIndex >= 0
			? String(initialWeaponIndex)
			: pickPreferredWeaponChoice(weapons, initialMode),
	);
	const [manualTarget, setManualTarget] = useState<string | null>(null);
	const [multiTargets, setMultiTargets] = useState<string[] | null>(null);
	const [modifier, setModifier] = useState<ModifierValue>("0");
	const [hidden, setHidden] = useState(false);

	// Ranged-specific controls
	const [fireMode, setFireMode] = useState<coc7e.Coc7eFireMode>("single");
	const [shotCount, setShotCount] = useState<string>("");
	const [burstRounds, setBurstRounds] = useState<string>("");
	const [distanceInput, setDistanceInput] = useState<string>("");
	const [rangeBand, setRangeBand] =
		useState<coc7e.Coc7eRangeBand>("unspecified");
	const [rangedMods, setRangedMods] = useState<coc7e.Coc7eRangedModifiers>({
		aiming: false,
		cover: false,
		pointBlank: false,
		movingTarget: false,
		largeTarget: false,
		firingIntoMelee: false,
	});

	useEffect(() => {
		if (initialWeaponIndex !== null && initialWeaponIndex >= 0) {
			setWeaponChoice(String(initialWeaponIndex));
		}
	}, [initialWeaponIndex]);

	const mapTargetIds = useMemo(() => {
		void tokenDocsVersion;
		return resolveMapTargetCharacterIds(
			mapSession,
			targetTokenIds,
			characters,
			attacker?.characterId ?? null,
		);
	}, [
		mapSession,
		targetTokenIds,
		tokenDocsVersion,
		characters,
		attacker?.characterId,
	]);

	const targetCandidates = useMemo(
		() =>
			characters.filter(
				(character) => character.characterId !== attacker?.characterId,
			),
		[characters, attacker?.characterId],
	);

	const effectiveTargetId = useMemo(() => {
		if (manualTarget !== null) {
			if (manualTarget === NO_TARGET_VALUE) return NO_TARGET_VALUE;
			if (targetCandidates.some((c) => c.characterId === manualTarget)) {
				return manualTarget;
			}
		}
		if (mapTargetIds[0]) return mapTargetIds[0];
		return NO_TARGET_VALUE;
	}, [manualTarget, targetCandidates, mapTargetIds]);

	const resolvedWeaponIndex = useMemo(() => {
		if (weaponChoice === UNARMED_VALUE) return null;
		const idx = Number(weaponChoice);
		if (Number.isInteger(idx) && idx >= 0 && idx < weapons.length) return idx;
		return weapons.length > 0 ? 0 : null;
	}, [weaponChoice, weapons.length]);

	const selectedWeapon =
		resolvedWeaponIndex !== null ? (weapons[resolvedWeaponIndex] ?? null) : null;
	const weaponCaps = useMemo(
		() => coc7e.coc7eWeaponCapabilities(selectedWeapon),
		[selectedWeapon],
	);
	const effectiveFireMode: coc7e.Coc7eFireMode = weaponCaps.allowedFireModes.includes(
		fireMode,
	)
		? fireMode
		: weaponCaps.defaultFireMode;
	const allowMultiTarget =
		effectiveFireMode === "multi_shot" || effectiveFireMode === "full_auto";
	const weaponSkillKey =
		selectedWeapon?.skillKey ??
		(mode === "ranged" && effectiveFireMode === "thrown" ? "投掷" : "格斗(斗殴)");
	const weaponSkillTarget = attacker
		? (skillValue(attacker, weaponSkillKey) ??
			(weaponSkillKey === "格斗(斗殴)" ? 25 : null))
		: null;
	const defaultFullAutoRounds = coc7e.coc7eFullAutoVolleySize(
		weaponSkillTarget ?? 50,
	);
	const effectiveShotCount =
		effectiveFireMode === "multi_shot"
			? Math.max(
					2,
					Math.min(
						weaponCaps.maxMultiShot,
						Number.parseInt(shotCount, 10) || weaponCaps.maxMultiShot,
					),
				)
			: Math.max(1, Math.min(coc7e.MAX_ATTACK_SHOTS, Number.parseInt(shotCount, 10) || 1));
	const effectiveBurstRounds =
		effectiveFireMode === "full_auto"
			? Math.max(
					3,
					Math.min(
						30,
						Number.parseInt(burstRounds, 10) || defaultFullAutoRounds,
					),
				)
			: weaponCaps.fixedBurstRounds ?? Math.max(
					2,
					Math.min(
						3,
						Number.parseInt(burstRounds, 10) || weaponCaps.defaultBurstRounds,
					),
				);
	const effectiveRangedTargets = useMemo(() => {
		const raw =
			multiTargets !== null
				? multiTargets.filter((id) =>
						targetCandidates.some((c) => c.characterId === id),
					)
				: mapTargetIds.length > 0
					? mapTargetIds
					: effectiveTargetId !== NO_TARGET_VALUE
						? [effectiveTargetId]
						: [];
		if (!allowMultiTarget) return raw.slice(0, 1);
		const limit =
			effectiveFireMode === "multi_shot" ? weaponCaps.maxMultiShot : coc7e.MAX_ATTACK_SHOTS;
		return raw.slice(0, limit);
	}, [
		multiTargets,
		targetCandidates,
		mapTargetIds,
		effectiveTargetId,
		allowMultiTarget,
		effectiveFireMode,
		weaponCaps.maxMultiShot,
	]);
	const weaponDamage = selectedWeapon?.damage ?? "1d3";
	const ammoCapacity = selectedWeapon?.ammo ?? null;
	const currentAmmo = coc7e.readWeaponAmmo(
		state?.weaponAmmo,
		resolvedWeaponIndex,
		ammoCapacity,
	);

	const usesBurst = effectiveFireMode === "burst" || effectiveFireMode === "full_auto";
	const plannedShots = allowMultiTarget ? effectiveShotCount : 1;
	const plannedAmmo = plannedShots * (usesBurst ? effectiveBurstRounds : 1);
	const invalidCount =
		(allowMultiTarget && shotCount !== "" && Number(shotCount) !== plannedShots) ||
		(usesBurst && burstRounds !== "" && Number(burstRounds) !== effectiveBurstRounds);
	const planError = invalidCount
		? t("coc7e.ranged.invalidCount")
		: effectiveRangedTargets.length > plannedShots
			? t("coc7e.ranged.tooManyTargets")
			: currentAmmo !== null && currentAmmo < plannedAmmo
				? t("coc7e.ranged.insufficientAmmo", { count: plannedAmmo })
				: null;
	const shotOrder = allowMultiTarget && effectiveRangedTargets.length && !planError
		? Array.from({ length: plannedShots }, (_, i) => {
				const id = effectiveRangedTargets[i % effectiveRangedTargets.length];
				return targetCandidates.find((c) => c.characterId === id)?.name;
			}).join(" → ")
		: null;

	const parsedDistance = useMemo(() => {
		const trimmed = distanceInput.trim();
		if (!trimmed) return null;
		const value = Number(trimmed);
		return Number.isFinite(value) && value >= 0 ? value : null;
	}, [distanceInput]);

	const rangedPreview = useMemo(() => {
		if (mode !== "ranged") return null;
		return coc7e.evaluateCoc7eRangedBand({
			distanceMeters: parsedDistance,
			rangeBandOverride: rangeBand,
			weaponRange:
				selectedWeapon?.range ??
				(effectiveFireMode === "thrown" ? "STR/5米" : ""),
			weaponDamage,
			fireMode: effectiveFireMode,
			attackerStr: sheet?.attributes.str ?? 50,
			attackerDex: sheet?.attributes.dex ?? 50,
		});
	}, [
		mode,
		parsedDistance,
		rangeBand,
		selectedWeapon?.range,
		weaponDamage,
		effectiveFireMode,
		sheet?.attributes.str,
		sheet?.attributes.dex,
	]);

	function switchMode(nextMode: coc7e.Coc7eAttackMode) {
		setMode(nextMode);
		if (nextMode === "ranged") {
			if (!selectedWeapon || weaponCaps.category === "melee") {
				const preferred = pickPreferredWeaponChoice(weapons, "ranged");
				setWeaponChoice(preferred);
				const nextWeapon =
					preferred !== UNARMED_VALUE ? (weapons[Number(preferred)] ?? null) : null;
				const nextCaps = coc7e.coc7eWeaponCapabilities(nextWeapon);
				setFireMode(nextCaps.defaultFireMode);
				setShotCount("");
				setBurstRounds("");
			}
		} else if (selectedWeapon && !weaponCaps.allowMelee) {
			setWeaponChoice(pickPreferredWeaponChoice(weapons, "melee"));
		}
	}

	function toggleMultiTarget(charId: string) {
		const current = effectiveRangedTargets;
		if (!allowMultiTarget) {
			setMultiTargets(current[0] === charId ? [] : [charId]);
			return;
		}
		const limit =
			effectiveFireMode === "multi_shot" ? weaponCaps.maxMultiShot : coc7e.MAX_ATTACK_SHOTS;
		const next = current.includes(charId)
			? current.filter((id) => id !== charId)
			: [...current, charId].slice(0, limit);
		setMultiTargets(next);
	}

	function toggleRangedMod(key: keyof coc7e.Coc7eRangedModifiers) {
		setRangedMods((prev) => ({ ...prev, [key]: !prev[key] }));
	}

	function handleReload() {
		if (!attacker || resolvedWeaponIndex === null || disabled) return;
		const sent = sendSessionCommand("rule:action", {
			action: "attack-reload",
			characterId: attacker.characterId,
			input: { weaponIndex: resolvedWeaponIndex },
		});
		if (!sent) toast.error(t("chat.notConnected"));
	}

	function submitAttack() {
		if (!attacker || disabled) return;
		const mod = Number(modifier);
		const bonusDice = mod > 0 ? mod : 0;
		const penaltyDice = mod < 0 ? Math.abs(mod) : 0;

		if (mode === "ranged") {
			const sent = sendSessionCommand("rule:action", {
				action: "attack-start",
				characterId: attacker.characterId,
				input: {
					mode: "ranged",
					fireMode: effectiveFireMode,
					weaponIndex: resolvedWeaponIndex,
					...(effectiveRangedTargets.length > 0
						? { targetCharacterIds: effectiveRangedTargets }
						: { targetCharacterId: null }),
					...(effectiveFireMode === "multi_shot" ||
					effectiveFireMode === "full_auto"
						? { shotCount: effectiveShotCount }
						: {}),
					...(effectiveFireMode === "burst" ||
					effectiveFireMode === "full_auto"
						? { burstRounds: effectiveBurstRounds }
						: {}),
					...(parsedDistance !== null ? { distanceMeters: parsedDistance } : {}),
					...(rangeBand !== "unspecified" ? { rangeBand } : {}),
					modifiers: rangedMods,
					bonusDice,
					penaltyDice,
					...(isGm && hidden ? { hidden: true } : {}),
				},
			});
			if (!sent) {
				toast.error(t("chat.notConnected"));
				return;
			}
			onSubmitted?.();
			return;
		}

		const targetCharacterId =
			effectiveTargetId === NO_TARGET_VALUE ? null : effectiveTargetId;
		const sent = sendSessionCommand("rule:action", {
			action: "attack-start",
			characterId: attacker.characterId,
			input: {
				mode: "melee",
				weaponIndex: resolvedWeaponIndex,
				targetCharacterId,
				bonusDice,
				penaltyDice,
				...(isGm && hidden ? { hidden: true } : {}),
			},
		});
		if (!sent) {
			toast.error(t("chat.notConnected"));
			return;
		}
		onSubmitted?.();
	}

	return (
		<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
			<div className="grid grid-cols-2 gap-1.5">
				<Button
					type="button"
					size="sm"
					variant={mode === "melee" ? "tonal" : "outline"}
					aria-pressed={mode === "melee"}
					onClick={() => switchMode("melee")}
				>
					<Swords className="size-3.5" aria-hidden="true" />
					{t("coc7e.ranged.modeMelee")}
				</Button>
				<Button
					type="button"
					size="sm"
					variant={mode === "ranged" ? "tonal" : "outline"}
					aria-pressed={mode === "ranged"}
					onClick={() => switchMode("ranged")}
				>
					<Crosshair className="size-3.5" aria-hidden="true" />
					{t("coc7e.ranged.modeRanged")}
				</Button>
			</div>

			{allowAttackerSelect && onSelectAttacker ? (
				<div className="flex flex-col gap-1">
					<span className="text-md-on-surface-variant text-label-small">
						{t("coc7e.combat.attacker")}
					</span>
					<Select
						value={attacker?.characterId ?? ""}
						onValueChange={onSelectAttacker}
					>
						<SelectTrigger className="h-9" aria-label={t("coc7e.combat.attacker")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{characters.map((character) => (
								<SelectItem
									key={character.characterId}
									value={character.characterId}
								>
									{character.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			) : null}

			<div className="flex flex-col gap-1">
				<span className="text-md-on-surface-variant text-label-small">
					{t("coc7e.combat.weapon")}
				</span>
				<Select
					value={
						resolvedWeaponIndex === null
							? UNARMED_VALUE
							: String(resolvedWeaponIndex)
					}
					onValueChange={(value) => {
						setWeaponChoice(value);
						const nextWeapon =
							value !== UNARMED_VALUE ? (weapons[Number(value)] ?? null) : null;
						const nextCaps = coc7e.coc7eWeaponCapabilities(nextWeapon);
						setFireMode(nextCaps.defaultFireMode);
						setShotCount("");
						setBurstRounds("");
					}}
				>
					<SelectTrigger className="h-9" aria-label={t("coc7e.combat.weapon")}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{weapons.map((weapon, index) => (
							<SelectItem key={`${weapon.name}-${index}`} value={String(index)}>
								{weapon.name} ({weapon.damage})
							</SelectItem>
						))}
						<SelectItem value={UNARMED_VALUE}>
							{t("coc7e.combat.unarmed")} (1d3)
						</SelectItem>
					</SelectContent>
				</Select>
				<div className="flex flex-wrap items-center gap-1.5 text-label-small text-md-on-surface-variant">
					<span>
						{t("coc7e.combat.weaponSummary", {
							skill: coc7e.coc7eSkillLabel(weaponSkillKey),
							target: weaponSkillTarget ?? "—",
							damage: rangedPreview?.damageExpression ?? weaponDamage,
						})}
					</span>
					{selectedWeapon?.impale ? (
						<Badge variant="soft" tone="warning" size="sm">
							{t("coc7e.combat.impaleTag")}
						</Badge>
					) : null}
					{ammoCapacity !== null && currentAmmo !== null ? (
						<div className="ml-auto flex items-center gap-1.5">
							<Badge variant="soft" tone="default" size="sm">
								{t("coc7e.ranged.ammoStatus", {
									current: currentAmmo,
									capacity: ammoCapacity,
								})}
							</Badge>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={disabled || currentAmmo >= ammoCapacity}
								onClick={handleReload}
								className="h-7 px-2 text-label-small"
							>
								<RotateCw className="size-3" aria-hidden="true" />
								{t("coc7e.ranged.reload")}
							</Button>
						</div>
					) : null}
				</div>
			</div>

			{mode === "ranged" ? (
				<>
					<div className="flex flex-col gap-1">
						<span className="text-md-on-surface-variant text-label-small">
							{t("coc7e.ranged.fireMode")}
						</span>
						<div className="flex flex-wrap gap-1">
							{FIRE_MODES.map((fm) => {
								const allowed = weaponCaps.allowedFireModes.includes(fm);
								return (
									<Button
										key={fm}
										type="button"
										size="sm"
										disabled={!allowed}
										variant={effectiveFireMode === fm ? "tonal" : "outline"}
										aria-pressed={effectiveFireMode === fm}
										onClick={() => {
											if (!allowed) return;
											setFireMode(fm);
											setShotCount("");
											setBurstRounds("");
										}}
									>
										{t(`coc7e.ranged.fireMode.${fm}` as Parameters<typeof t>[0])}
									</Button>
								);
							})}
						</div>
					</div>

					{effectiveFireMode === "multi_shot" ||
					effectiveFireMode === "burst" ||
					effectiveFireMode === "full_auto" ? (
						<div className="grid grid-cols-2 gap-2">
							{effectiveFireMode === "multi_shot" ||
							effectiveFireMode === "full_auto" ? (
								<label className="flex flex-col gap-1 text-label-small text-md-on-surface-variant">
									<span>{t("coc7e.ranged.shotCount")}</span>
									<Input
										type="number"
										min={effectiveFireMode === "multi_shot" ? 2 : 1}
										max={
											effectiveFireMode === "multi_shot"
												? weaponCaps.maxMultiShot
												: coc7e.MAX_ATTACK_SHOTS
										}
										value={shotCount || String(effectiveShotCount)}
										onChange={(e) => setShotCount(e.target.value)}
										aria-label={t("coc7e.ranged.shotCount")}
										className="h-8 font-mono tabular-nums"
									/>
								</label>
							) : null}
							{effectiveFireMode === "burst" ||
							effectiveFireMode === "full_auto" ? (
								<label className="flex flex-col gap-1 text-label-small text-md-on-surface-variant">
									<span>{t("coc7e.ranged.burstRounds")}</span>
									<Input
										type="number"
										min={effectiveFireMode === "full_auto" ? 3 : 2}
										max={effectiveFireMode === "full_auto" ? 30 : 3}
										value={burstRounds || String(effectiveBurstRounds)}
										readOnly={effectiveFireMode === "burst" && weaponCaps.fixedBurstRounds !== undefined}
										onChange={(e) => setBurstRounds(e.target.value)}
										aria-label={t("coc7e.ranged.burstRounds")}
										className="h-8 font-mono tabular-nums"
									/>
								</label>
							) : null}
						</div>
					) : null}

					<div className="grid grid-cols-2 gap-2">
						<label className="flex flex-col gap-1 text-label-small text-md-on-surface-variant">
							<span>{t("coc7e.ranged.distanceMeters")}</span>
							<Input
								type="text"
								inputMode="decimal"
								placeholder={t("coc7e.ranged.distancePlaceholder")}
								value={distanceInput}
								onChange={(e) => setDistanceInput(e.target.value)}
								aria-label={t("coc7e.ranged.distanceMeters")}
								className="h-9 font-mono tabular-nums"
							/>
						</label>
						<div className="flex flex-col gap-1">
							<span className="text-label-small text-md-on-surface-variant">
								{t("coc7e.ranged.rangeBand")}
							</span>
							<Select
								value={rangeBand}
								onValueChange={(v) => setRangeBand(v as coc7e.Coc7eRangeBand)}
							>
								<SelectTrigger
									className="h-9"
									aria-label={t("coc7e.ranged.rangeBand")}
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{RANGE_BANDS.map((band) => (
										<SelectItem key={band} value={band}>
											{t(
												`coc7e.ranged.rangeBand.${band}` as Parameters<
													typeof t
												>[0],
											)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					</div>
					<p className="text-label-small text-md-on-surface-variant">
						{t("coc7e.ranged.mapDistanceNote")}
					</p>

					{rangedPreview ? (
						<div className="flex flex-wrap items-center gap-1.5 text-label-small">
							<Badge
								variant="soft"
								tone={rangedPreview.outOfRange ? "danger" : "default"}
								size="sm"
							>
								{t(
									`coc7e.ranged.rangeBand.${rangedPreview.rangeBand}` as Parameters<
										typeof t
									>[0],
								)}
							</Badge>
							{!rangedPreview.outOfRange ? (
								<Badge variant="soft" tone="accent" size="sm">
									{coc7e.CheckDifficultyLabel[rangedPreview.difficulty]}
								</Badge>
							) : (
								<span className="text-danger">
									{t("coc7e.ranged.outOfRangeWarn")}
								</span>
							)}
						</div>
					) : null}

					<div className="flex flex-col gap-1">
						<span className="text-md-on-surface-variant text-label-small">
							{t("coc7e.ranged.modifiers")}
						</span>
						<div className="flex flex-wrap gap-1">
							{(
								[
									"aiming",
									"pointBlank",
									"largeTarget",
									"cover",
									"movingTarget",
									"firingIntoMelee",
								] as const
							).map((key) => (
								<Button
									key={key}
									type="button"
									size="sm"
									variant={rangedMods[key] ? "tonal" : "outline"}
									aria-pressed={rangedMods[key]}
									onClick={() => toggleRangedMod(key)}
								>
									{t(`coc7e.ranged.mod.${key}` as Parameters<typeof t>[0])}
								</Button>
							))}
						</div>
					</div>
				</>
			) : null}

			<div className="flex flex-col gap-1">
				<div className="flex items-center justify-between gap-2">
					<span className="text-md-on-surface-variant text-label-small">
						{t("coc7e.combat.target")}
					</span>
					{mapTargetIds.length > 0 ? (
						<span className="inline-flex items-center gap-1 text-label-small text-md-secondary">
							<Crosshair className="size-3" aria-hidden="true" />
							{t("coc7e.combat.mapTargets")}
						</span>
					) : null}
				</div>
				{mode === "ranged" ? (
					<div className="flex flex-col gap-1.5">
						<div className="flex flex-wrap gap-1.5">
							{targetCandidates.map((character) => {
								const selected = effectiveRangedTargets.includes(
									character.characterId,
								);
								return (
									<Button
										key={character.characterId}
										type="button"
										size="sm"
										variant={selected ? "tonal" : "outline"}
										aria-pressed={selected}
										onClick={() => toggleMultiTarget(character.characterId)}
									>
										{mapTargetIds.includes(character.characterId) ? (
											<Crosshair className="size-3.5" aria-hidden="true" />
										) : null}
										{character.name}
									</Button>
								);
							})}
						</div>
						<div aria-live="polite" className="break-words text-label-small text-md-on-surface-variant">
							{planError ? (
								<span className="text-md-error">{planError}</span>
							) : (
								<>
									{shotOrder
										? t("coc7e.ranged.sequence", { order: shotOrder })
										: t(allowMultiTarget ? "coc7e.ranged.multiTargetHint" : "coc7e.ranged.singleTargetHint")}
									{currentAmmo !== null && plannedAmmo > 1 ? (
										<div>{t("coc7e.ranged.plannedAmmo", { count: plannedAmmo })}</div>
									) : null}
								</>
							)}
						</div>
					</div>
				) : (
					<>
						{mapTargetIds.length > 0 ? (
							<div className="flex flex-wrap gap-1.5">
								{mapTargetIds.map((charId) => {
									const targetChar = characters.find(
										(c) => c.characterId === charId,
									);
									if (!targetChar) return null;
									const active = effectiveTargetId === charId;
									return (
										<Button
											key={charId}
											type="button"
											size="sm"
											variant={active ? "tonal" : "outline"}
											onClick={() => setManualTarget(charId)}
										>
											<Crosshair className="size-3.5" aria-hidden="true" />
											{targetChar.name}
										</Button>
									);
								})}
							</div>
						) : null}
						<Select
							value={effectiveTargetId}
							onValueChange={(value) => setManualTarget(value)}
						>
							<SelectTrigger className="h-9" aria-label={t("coc7e.combat.target")}>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NO_TARGET_VALUE}>
									{t("coc7e.combat.noTarget")}
								</SelectItem>
								{targetCandidates.map((character) => (
									<SelectItem
										key={character.characterId}
										value={character.characterId}
									>
										{character.name}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</>
				)}
			</div>

			<div className="flex flex-col gap-1">
				<span className="text-md-on-surface-variant text-label-small">
					{t("coc7e.combat.diceModifier")}
				</span>
				<div className="grid grid-cols-5 gap-1">
					{MODIFIERS.map((value) => (
						<Button
							key={value}
							type="button"
							size="sm"
							variant={modifier === value ? "tonal" : "outline"}
							onClick={() => setModifier(value)}
							aria-pressed={modifier === value}
						>
							{value === "0" ? "0" : Number(value) > 0 ? `+${value}` : value}
						</Button>
					))}
				</div>
			</div>

			{isGm ? (
				<label className="flex items-center justify-between gap-2 text-label-medium text-md-on-surface">
					<span className="inline-flex items-center gap-1.5">
						<EyeOff
							className="size-3.5 text-md-on-surface-variant"
							aria-hidden="true"
						/>
						{t("coc7e.combat.hiddenAttack")}
					</span>
					<Switch checked={hidden} onCheckedChange={setHidden} />
				</label>
			) : null}

			<Button
				type="button"
				disabled={
					!attacker ||
					disabled ||
					Boolean(mode === "ranged" && (planError || (rangedPreview?.outOfRange && !mapSession)))
				}
				onClick={submitAttack}
				className="w-full"
			>
				{mode === "ranged" ? (
					<Crosshair className="size-4" aria-hidden="true" />
				) : (
					<Swords className="size-4" aria-hidden="true" />
				)}
				{mode === "ranged"
					? t("coc7e.ranged.launch")
					: t("coc7e.combat.launch")}
			</Button>
		</div>
	);
}
