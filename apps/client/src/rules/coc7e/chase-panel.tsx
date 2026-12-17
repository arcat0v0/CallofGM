import { coc7e, type SnapshotCharacter } from "@cogm/shared";
import {
	ArrowLeft,
	ArrowRight,
	Flag,
	Play,
	RotateCcw,
	ShieldAlert,
	ShieldPlus,
	SkipForward,
	Square,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldDescription,
	FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";

function sendChaseAction(payload: Record<string, unknown>) {
	if (!sendSessionCommand("rule:action", payload)) {
		toast.error(t("chat.notConnected"));
	}
}

function ChaseSetupForm({
	characters,
}: {
	characters: readonly SnapshotCharacter[];
}) {
	const [name, setName] = useState("");
	const [mode, setMode] = useState<coc7e.Coc7eChaseMode>("foot");
	const [startingGap, setStartingGap] = useState("2");
	const [startIndex, setStartIndex] = useState("0");
	const [locationCount, setLocationCount] = useState("7");
	const [allowFasterPrey, setAllowFasterPrey] = useState(false);
	const [allowSlowerPursuer, setAllowSlowerPursuer] = useState(false);
	const [roles, setRoles] = useState<Record<string, coc7e.Coc7eChaseRole>>(() =>
		Object.fromEntries(
			characters.slice(0, 2).map((c, idx) => [
				c.characterId,
				idx === 0 ? "pursuer" : "prey",
			]),
		),
	);
	const [vehicleMovs, setVehicleMovs] = useState<Record<string, string>>({});

	const gapNum = Math.max(0, Math.min(30, Number.parseInt(startingGap, 10) || 0));
	const startNum = Math.max(0, Math.min(30, Number.parseInt(startIndex, 10) || 0));
	const countNum = Math.max(2, Math.min(50, Number.parseInt(locationCount, 10) || 7));
	const totalTrack = coc7e.chaseTrackLength(startNum, gapNum, countNum);

	const selectedEntries = characters
		.filter((c) => roles[c.characterId] !== undefined)
		.map((c) => {
			const vMov = Number.parseInt(vehicleMovs[c.characterId] ?? "", 10);
			return {
				characterId: c.characterId,
				role: roles[c.characterId]!,
				...(mode === "vehicle" && Number.isInteger(vMov) && vMov >= 1 && vMov <= 30
					? { vehicleMov: vMov }
					: {}),
			};
		});
	const canInit =
		selectedEntries.some((p) => p.role === "pursuer") &&
		selectedEntries.some((p) => p.role === "prey");

	return (
		<div className="flex flex-col gap-3 rounded-xl bg-md-surface-container p-3">
			<div className="grid gap-2 sm:grid-cols-2">
				<Field>
					<FieldLabel htmlFor="coc-chase-name">{t("coc7e.chase.name")}</FieldLabel>
					<Input
						id="coc-chase-name"
						value={name}
						placeholder={t("coc7e.chase.namePlaceholder")}
						onChange={(e) => setName(e.target.value)}
					/>
				</Field>
				<Field>
					<FieldLabel>{t("coc7e.chase.mode")}</FieldLabel>
					<Select
						value={mode}
						onValueChange={(v) => setMode(v as coc7e.Coc7eChaseMode)}
					>
						<SelectTrigger aria-label={t("coc7e.chase.mode")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent position="popper">
							<SelectGroup>
								<SelectItem value="foot">{t("coc7e.chase.mode.foot")}</SelectItem>
								<SelectItem value="vehicle">{t("coc7e.chase.mode.vehicle")}</SelectItem>
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
			</div>
			<div className="grid grid-cols-3 gap-2">
				<Field>
					<FieldLabel htmlFor="coc-chase-gap">{t("coc7e.chase.startingGap")}</FieldLabel>
					<Input
						id="coc-chase-gap"
						type="number"
						min={0}
						max={30}
						value={startingGap}
						onChange={(e) => setStartingGap(e.target.value)}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="coc-chase-start">{t("coc7e.chase.startIndex")}</FieldLabel>
					<Input
						id="coc-chase-start"
						type="number"
						min={0}
						max={30}
						value={startIndex}
						onChange={(e) => setStartIndex(e.target.value)}
					/>
				</Field>
				<Field>
					<FieldLabel htmlFor="coc-chase-locs">{t("coc7e.chase.locationCount")}</FieldLabel>
					<Input
						id="coc-chase-locs"
						type="number"
						min={2}
						max={50}
						value={locationCount}
						onChange={(e) => setLocationCount(e.target.value)}
					/>
				</Field>
			</div>
			<FieldDescription>
				{t("coc7e.chase.trackPreview", {
					total: String(totalTrack),
					last: String(totalTrack - 1),
				})}
			</FieldDescription>
			<div className="flex flex-wrap gap-4">
				<label className="flex cursor-pointer items-center gap-2 text-body-small">
					<Checkbox
						checked={allowFasterPrey}
						onCheckedChange={(v) => setAllowFasterPrey(v === true)}
					/>
					{t("coc7e.chase.allowFasterPrey")}
				</label>
				<label className="flex cursor-pointer items-center gap-2 text-body-small">
					<Checkbox
						checked={allowSlowerPursuer}
						onCheckedChange={(v) => setAllowSlowerPursuer(v === true)}
					/>
					{t("coc7e.chase.allowSlowerPursuer")}
				</label>
			</div>
			<div className="flex flex-col gap-1.5">
				{characters.map((character) => {
					const role = roles[character.characterId];
					const checked = role !== undefined;
					return (
						<div
							key={character.characterId}
							className="flex flex-wrap items-center gap-2 rounded-lg bg-md-surface-container-high px-2.5 py-1.5"
						>
							<Checkbox
								aria-label={character.name}
								checked={checked}
								onCheckedChange={(v) => {
									setRoles((prev) => {
										const next = { ...prev };
										if (v === true) next[character.characterId] = "pursuer";
										else delete next[character.characterId];
										return next;
									});
								}}
							/>
							<span className="min-w-0 flex-1 truncate text-body-small">
								{character.name}
							</span>
							{checked ? (
								<>
									<Select
										value={role}
										onValueChange={(v) =>
											setRoles((prev) => ({
												...prev,
												[character.characterId]: v as coc7e.Coc7eChaseRole,
											}))
										}
									>
										<SelectTrigger className="h-8 w-24">
											<SelectValue />
										</SelectTrigger>
										<SelectContent position="popper">
											<SelectGroup>
												<SelectItem value="pursuer">
													{t("coc7e.chase.role.pursuer")}
												</SelectItem>
												<SelectItem value="prey">
													{t("coc7e.chase.role.prey")}
												</SelectItem>
											</SelectGroup>
										</SelectContent>
									</Select>
									{mode === "vehicle" ? (
										<Input
											className="h-8 w-20"
											type="number"
											min={1}
											max={30}
											placeholder={t("coc7e.chase.vehicleMov")}
											value={vehicleMovs[character.characterId] ?? ""}
											onChange={(e) =>
												setVehicleMovs((prev) => ({
													...prev,
													[character.characterId]: e.target.value,
												}))
											}
										/>
									) : null}
								</>
							) : null}
						</div>
					);
				})}
			</div>
			<div>
				<Button
					type="button"
					variant="primary"
					size="sm"
					disabled={!canInit}
					onClick={() =>
						sendChaseAction({
							action: "chase-init",
							input: {
								...(name.trim() ? { name: name.trim() } : {}),
								mode,
								startingGap: gapNum,
								startIndex: startNum,
								locationCount: countNum,
								allowFasterPrey,
								allowSlowerPursuer,
								participants: selectedEntries,
							},
						})
					}
				>
					<Flag data-icon="inline-start" />
					{t("coc7e.chase.init")}
				</Button>
			</div>
		</div>
	);
}

function LocationEditor({ chase }: { chase: coc7e.Coc7eChaseState }) {
	const [locIndex, setLocIndex] = useState("0");
	const index = Math.max(
		0,
		Math.min(chase.locations.length - 1, Number.parseInt(locIndex, 10) || 0),
	);
	const current = chase.locations[index]!;
	const [locName, setLocName] = useState(current.name);
	const [kind, setKind] = useState<coc7e.Coc7eChaseLocationKind>(current.kind);
	const [skillKey, setSkillKey] = useState(current.skillKey ?? "dex");
	const [extraCost, setExtraCost] = useState(String(current.extraActionCost));
	const [damageFormula, setDamageFormula] = useState(current.damageFormula ?? "");
	const [hidden, setHidden] = useState(current.hidden);

	const selectIndex = (value: string) => {
		setLocIndex(value);
		const target = chase.locations[Number.parseInt(value, 10) || 0];
		if (!target) return;
		setLocName(target.name);
		setKind(target.kind);
		setSkillKey(target.skillKey ?? "dex");
		setExtraCost(String(target.extraActionCost));
		setDamageFormula(target.damageFormula ?? "");
		setHidden(target.hidden);
	};

	return (
		<div className="flex flex-col gap-2 rounded-xl bg-md-surface-container-high p-3">
			<div className="grid gap-2 sm:grid-cols-2">
				<Field>
					<FieldLabel>{t("coc7e.chase.locationIndex")}</FieldLabel>
					<Select value={String(index)} onValueChange={selectIndex}>
						<SelectTrigger aria-label={t("coc7e.chase.locationIndex")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent position="popper">
							<SelectGroup>
								{chase.locations.map((loc) => (
									<SelectItem key={loc.index} value={String(loc.index)}>
										#{loc.index} · {loc.name}
									</SelectItem>
								))}
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
				<Field>
					<FieldLabel>{t("coc7e.chase.locationKind")}</FieldLabel>
					<Select
						value={kind}
						onValueChange={(v) => setKind(v as coc7e.Coc7eChaseLocationKind)}
					>
						<SelectTrigger aria-label={t("coc7e.chase.locationKind")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent position="popper">
							<SelectGroup>
								<SelectItem value="normal">{t("coc7e.chase.location.normal")}</SelectItem>
								<SelectItem value="obstacle">{t("coc7e.chase.location.obstacle")}</SelectItem>
								<SelectItem value="hazard">{t("coc7e.chase.location.hazard")}</SelectItem>
							</SelectGroup>
						</SelectContent>
					</Select>
				</Field>
			</div>
			<div className="grid gap-2 sm:grid-cols-3">
				<Field>
					<FieldLabel>{t("coc7e.chase.locationName")}</FieldLabel>
					<Input value={locName} onChange={(e) => setLocName(e.target.value)} />
				</Field>
				<Field>
					<FieldLabel>{t("coc7e.chase.locationSkill")}</FieldLabel>
					<Input value={skillKey} onChange={(e) => setSkillKey(e.target.value)} />
				</Field>
				<Field>
					<FieldLabel>{t("coc7e.chase.locationDamage")}</FieldLabel>
					<Input
						value={damageFormula}
						placeholder="1d6"
						onChange={(e) => setDamageFormula(e.target.value)}
					/>
				</Field>
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex items-center gap-3">
					<Field className="w-28">
						<FieldLabel>{t("coc7e.chase.locationExtraCost")}</FieldLabel>
						<Input
							type="number"
							min={0}
							max={5}
							value={extraCost}
							onChange={(e) => setExtraCost(e.target.value)}
						/>
					</Field>
					<label className="flex cursor-pointer items-center gap-2 pt-5 text-body-small">
						<Checkbox
							checked={hidden}
							onCheckedChange={(v) => setHidden(v === true)}
						/>
						{t("coc7e.chase.locationHidden")}
					</label>
				</div>
				<Button
					type="button"
					size="sm"
					variant="outline"
					onClick={() =>
						sendChaseAction({
							action: "chase-set-location",
							input: {
								index,
								name: locName.trim() || `地点 ${index + 1}`,
								kind,
								skillKey: skillKey.trim() || null,
								extraActionCost: Math.max(
									0,
									Math.min(5, Number.parseInt(extraCost, 10) || 0),
								),
								damageFormula: damageFormula.trim() || null,
								hidden,
							},
						})
					}
				>
					{t("coc7e.chase.saveLocation")}
				</Button>
			</div>
		</div>
	);
}

export function Coc7eChasePanel({
	isGm,
	characters,
	ownCharacterIds,
	ruleState,
}: {
	isGm: boolean;
	characters: readonly SnapshotCharacter[];
	ownCharacterIds: readonly string[];
	ruleState: unknown;
}) {
	const [setupOpen, setSetupOpen] = useState(false);
	const [showLocEditor, setShowLocEditor] = useState(false);
	const [confirmNextRound, setConfirmNextRound] = useState(false);
	const [confirmEnd, setConfirmEnd] = useState(false);

	const { chase } = coc7e.readCoc7eRuleState(ruleState);

	if (!chase) {
		if (!isGm) return null;
		return (
			<div className="flex flex-col gap-2 border-t border-md-outline-variant/40 pt-3">
				<div className="flex items-center justify-between gap-2">
					<span className="text-label-large">{t("coc7e.chase.title")}</span>
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => setSetupOpen((open) => !open)}
					>
						<Flag data-icon="inline-start" />
						{t(setupOpen ? "coc7e.chase.closeSetup" : "coc7e.chase.openSetup")}
					</Button>
				</div>
				{setupOpen ? <ChaseSetupForm characters={characters} /> : null}
			</div>
		);
	}

	const acting = chase.participants[chase.turnIndex];
	const canActFor = (p: coc7e.Coc7eChaseParticipant, idx: number) =>
		chase.phase === "active" &&
		p.status === "active" &&
		(isGm || (idx === chase.turnIndex && ownCharacterIds.includes(p.characterId)));
	const hasUnspent = chase.participants.some(
		(p) => p.status === "active" && p.actionsRemaining > 0,
	);
	const actingLocation = acting ? chase.locations[acting.position] : undefined;

	return (
		<section
			aria-label={t("coc7e.chase.title")}
			className="flex flex-col gap-3 border-t border-md-outline-variant/40 pt-3"
		>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<div className="flex flex-wrap items-center gap-2">
					<h4 className="text-title-small">{chase.name}</h4>
					<Badge variant="soft" size="sm">
						{t(`coc7e.chase.mode.${chase.mode}`)}
					</Badge>
					{chase.phase === "active" ? (
						<Badge variant="soft" tone="accent" size="sm">
							{t("coc7e.chase.round", { round: String(chase.round) })}
						</Badge>
					) : null}
				</div>
				{acting && chase.phase === "active" ? (
					<span className="text-label-medium text-md-on-surface-variant">
						{t("coc7e.chase.acting", { name: acting.name })}
					</span>
				) : null}
			</div>

			{chase.phase === "setup" ? (
				<p className="text-body-small text-md-on-surface-variant">
					{t("coc7e.chase.setupReady")}
				</p>
			) : null}

			{/* 赛道位置列表 */}
			<div className="flex gap-1.5 overflow-x-auto pb-1">
				{chase.locations.map((loc) => {
					const occupants = chase.participants.filter(
						(p) => p.position === loc.index,
					);
					return (
						<div
							key={loc.index}
							className="flex min-w-24 shrink-0 flex-col gap-1 rounded-xl bg-md-surface-container p-2 text-label-small"
						>
							<div className="flex items-center justify-between gap-1">
								<span className="font-mono">#{loc.index}</span>
								{loc.kind !== "normal" ? (
									<Badge
										variant="soft"
										tone={loc.kind === "hazard" ? "danger" : "warning"}
										size="sm"
									>
										{t(`coc7e.chase.location.${loc.kind}`)}
									</Badge>
								) : null}
							</div>
							<span className="truncate text-md-on-surface-variant">
								{loc.name}
							</span>
							<div className="flex flex-wrap gap-1">
								{occupants.map((p) => (
									<Badge
										key={p.characterId}
										variant="soft"
										tone={p.role === "pursuer" ? "danger" : "accent"}
										size="sm"
									>
										{p.name}
									</Badge>
								))}
							</div>
						</div>
					);
				})}
			</div>

			{/* 参与者列表（按 DEX 顺序） */}
			<div className="flex flex-col gap-1.5">
				{chase.participants.map((p, idx) => {
					const isCurrent =
						chase.phase === "active" &&
						p.status === "active" &&
						idx === chase.turnIndex;
					const actionable = canActFor(p, idx);
					const loc = chase.locations[p.position];
					return (
						<div
							key={p.characterId}
							className={`flex flex-col gap-2 rounded-xl p-2.5 ${
								isCurrent
									? "bg-md-secondary-container text-md-on-secondary-container"
									: "bg-md-surface-container"
							}`}
						>
							<div className="flex flex-wrap items-center gap-1.5 text-body-small">
								<strong className="min-w-0 truncate">{p.name}</strong>
								<Badge variant="soft" size="sm">
									{t(`coc7e.chase.role.${p.role}`)}
								</Badge>
								<Badge variant="soft" size="sm">
									DEX {p.dex}
								</Badge>
								<Badge variant="soft" size="sm">
									{t("coc7e.chase.movDetail", {
										base: String(p.baseMov),
										adjusted: String(p.adjustedMov),
									})}
								</Badge>
								<Badge variant="soft" size="sm">
									#{p.position}
								</Badge>
								<Badge variant="soft" tone="accent" size="sm">
									{t("coc7e.chase.actions", {
										remaining: String(p.actionsRemaining),
										total: String(p.actionsPerRound),
									})}
								</Badge>
								{p.cautiousBonusDice > 0 ? (
									<Badge variant="soft" tone="warning" size="sm">
										{t("coc7e.chase.cautiousBonus", {
											count: String(p.cautiousBonusDice),
										})}
									</Badge>
								) : null}
								{p.status !== "active" ? (
									<Badge variant="soft" tone="danger" size="sm">
										{t(`coc7e.chase.status.${p.status}`)}
									</Badge>
								) : null}
							</div>
							{actionable ? (
								<div className="flex flex-wrap gap-1.5">
									<Button
										type="button"
										size="sm"
										variant="primary"
										disabled={p.actionsRemaining < 1}
										onClick={() =>
											sendChaseAction({
												action: "chase-move",
												characterId: p.characterId,
												input: { direction: "forward" },
											})
										}
									>
										<ArrowRight data-icon="inline-start" />
										{t("coc7e.chase.moveForward")}
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										disabled={p.actionsRemaining < 1}
										onClick={() =>
											sendChaseAction({
												action: "chase-move",
												characterId: p.characterId,
												input: { direction: "backward" },
											})
										}
									>
										<ArrowLeft data-icon="inline-start" />
										{t("coc7e.chase.moveBackward")}
									</Button>
									<Button
										type="button"
										size="sm"
										variant="tertiary"
										disabled={p.actionsRemaining < 1}
										onClick={() =>
											sendChaseAction({
												action: "chase-cautious",
												characterId: p.characterId,
												input: { advance: false },
											})
										}
									>
										<ShieldPlus data-icon="inline-start" />
										{t("coc7e.chase.cautious")}
									</Button>
									{loc && loc.kind !== "normal" ? (
										<Button
											type="button"
											size="sm"
											variant="dangerSoft"
											onClick={() =>
												sendChaseAction({
													action: "chase-hazard-check",
													characterId: p.characterId,
													input: {
														locationIndex: loc.index,
														useCautiousBonus: true,
													},
												})
											}
										>
											<ShieldAlert data-icon="inline-start" />
											{t("coc7e.chase.hazardCheck", {
												kind: t(`coc7e.chase.location.${loc.kind}`),
											})}
										</Button>
									) : null}
								</div>
							) : null}
						</div>
					);
				})}
			</div>

			{/* GM 管理按钮 */}
			{isGm ? (
				<div className="flex flex-col gap-2">
					<div className="flex flex-wrap gap-2">
						{chase.phase === "setup" ? (
							<Button
								type="button"
								size="sm"
								variant="primary"
								onClick={() => sendChaseAction({ action: "chase-start" })}
							>
								<Play data-icon="inline-start" />
								{t("coc7e.chase.start")}
							</Button>
						) : (
							<Button
								type="button"
								size="sm"
								variant="tertiary"
								onClick={() => {
									if (hasUnspent) setConfirmNextRound(true);
									else
										sendChaseAction({
											action: "chase-next-round",
											input: { force: false },
										});
								}}
							>
								<SkipForward data-icon="inline-start" />
								{t("coc7e.chase.nextRound")}
							</Button>
						)}
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => setShowLocEditor((v) => !v)}
						>
							{t("coc7e.chase.configureLocation")}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => sendChaseAction({ action: "chase-restart" })}
						>
							<RotateCcw data-icon="inline-start" />
							{t("coc7e.chase.restart")}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="dangerSoft"
							onClick={() => setConfirmEnd(true)}
						>
							<Square data-icon="inline-start" />
							{t("coc7e.chase.end")}
						</Button>
					</div>
					{showLocEditor ? <LocationEditor chase={chase} /> : null}
				</div>
			) : actingLocation && actingLocation.kind !== "normal" ? null : null}

			<ConfirmDialog
				icon={SkipForward}
				variant="warning"
				open={confirmNextRound}
				onOpenChange={setConfirmNextRound}
				title={t("coc7e.chase.confirmNextRoundTitle")}
				description={t("coc7e.chase.confirmNextRoundDesc")}
				confirmLabel={t("coc7e.chase.confirmNextRoundAction")}
				onConfirm={() => {
					setConfirmNextRound(false);
					sendChaseAction({
						action: "chase-next-round",
						input: { force: true },
					});
				}}
			/>

			<ConfirmDialog
				icon={Square}
				open={confirmEnd}
				onOpenChange={setConfirmEnd}
				title={t("coc7e.chase.endTitle")}
				description={t("coc7e.chase.endDescription")}
				confirmLabel={t("coc7e.chase.end")}
				variant="danger"
				onConfirm={() => {
					setConfirmEnd(false);
					sendChaseAction({ action: "chase-end" });
				}}
			/>
		</section>
	);
}
