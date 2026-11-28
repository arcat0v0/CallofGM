import { daggerheart as dh, type SnapshotCharacter } from "@cogm/shared";
import { useState } from "react";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NumberStepper } from "@/components/ui/number-stepper";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { HiddenRollSwitch } from "@/features/session-live/hidden-roll-switch";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import type { RuleCheckPanelProps, RuleDiceTrayProps } from "../types";
import { parseSheet, traitLabel } from "./views";
import { AttackRangeHint, useMapAttackTarget } from "./attack-range";
import { ResourceControls } from "./resource-controls";

export function Controls({
	character,
	characters,
	gm,
	hidden,
	disabled,
	request,
	initialWeapon,
	onError,
	onSubmitted,
	onHiddenChange,
	ruleState,
}: {
	character: SnapshotCharacter;
	characters: SnapshotCharacter[];
	gm: boolean;
	hidden: boolean;
	disabled: boolean;
	request?: boolean;
	initialWeapon?: "primary" | "secondary";
	onError(message: string): void;
	onSubmitted?: () => void;
	onHiddenChange?(hidden: boolean): void;
	ruleState?: unknown;
}) {
	const [mode, setMode] = useState(initialWeapon ? "attack" : "action");
	const [trait, setTrait] = useState("none");
	const [explicitTarget, setTarget] = useState<string | null>(null);
	const mapTarget = useMapAttackTarget(character.characterId);
	const target = explicitTarget ?? (characters.some(other => other.characterId === mapTarget) ? mapTarget ?? "" : "");
	const [weapon, setWeapon] = useState<string>(initialWeapon ?? "primary");
	const [spellcastSource, setSpellcastSource] = useState("auto");
	const [tagAttack, setTagAttack] = useState(false);
	const [partnerWeapon, setPartnerWeapon] = useState("primary");
	const [advantage, setAdvantage] = useState("0");
	const [disadvantage, setDisadvantage] = useState("0");
	const [difficulty, setDifficulty] = useState("");
	const [damage, setDamage] = useState("");
	const [experiences, setExperiences] = useState<string[]>([]);
	const [allies, setAllies] = useState<string[]>([]);
	const [allyTraits, setAllyTraits] = useState<Record<string, string>>({});
	const sheet = parseSheet(character.sheet);
	const runtime = dh.RuleState.safeParse(ruleState ?? {});
	const pending =
		runtime.success &&
		Object.hasOwn(runtime.data.pendingTagTeams, character.characterId)
			? runtime.data.pendingTagTeams[character.characterId]
			: undefined;
	const hope = dh.PublicSessionState.safeParse(character.state);
	const availableHope = hope.success ? hope.data.hope : undefined;
	const cost = experiences.length + (mode === "tag" ? 3 : 0);
	const canAfford = availableHope === undefined || availableHope >= cost;
	const isTagAttack = mode === "tag" && tagAttack;
	const base = {
		experiences,
		advantage: Number(advantage),
		disadvantage: Number(disadvantage),
	};
	const options =
		mode === "attack"
			? dh.AttackInput.safeParse({ ...base, targetId: target, weapon, spellcastSource: spellcastSource === "auto" ? undefined : spellcastSource })
			: dh.RollOptions.safeParse({
					...base,
					trait: trait === "none" ? undefined : trait,
					difficulty: difficulty.trim() ? Number(difficulty) : undefined,
				});
	const damageInput = dh.parseDamageExpression(damage.trim());
	const coordinated = mode === "group" || mode === "help" || mode === "tag";
	const isAdversary = mode === "adversary";
	const publicOnly = coordinated || isAdversary || mode === "damage";
	const modes = [
		"action",
		"reaction",
		"attack",
		...(request ? [] : ["damage"]),
	];
	if (!request && gm)
		modes.push(
			...(character.kind === "npc" ? ["adversary"] : ["group", "help", "tag"]),
		);
	const missingParticipants = coordinated && !allies.length;
	const missingDifficulty = mode === "group" && !difficulty.trim();
	const missingTarget = isTagAttack && !target;
	const validAdversary =
		Boolean(target) &&
		dh.RollOptions.shape.modifier.safeParse(Number(difficulty)).success;
	const validRoll =
		options.success &&
		canAfford &&
		!missingParticipants &&
		!missingDifficulty &&
		!missingTarget;
	const valid =
		mode === "damage"
			? Boolean(damageInput)
			: isAdversary
				? validAdversary
				: validRoll;
	const blocked = disabled || !valid || (hidden && publicOnly);
	function sendAction(action: string, input: unknown) {
		return sendSessionCommand("rule:action", {
			characterId: character.characterId,
			action,
			input,
		});
	}
	function finish(sent: string | null) {
		if (!sent) onError(t("chat.notConnected"));
		else onSubmitted?.();
	}
	function submit() {
		if (blocked) return;
		if (mode === "damage")
			return finish(sendAction("damage-roll", damageInput));
		if (isAdversary)
			return finish(
				sendAction("adversary-attack", {
					targetId: target,
					bonus: Number(difficulty),
				}),
			);
		if (mode === "group")
			return finish(
				sendAction("group-roll", {
					leader: options.data,
					participants: allies.map((characterId) => ({
						characterId,
						options: {
							trait:
								allyTraits[characterId] === "none"
									? undefined
									: allyTraits[characterId],
						},
					})),
				}),
			);
		if (mode === "help")
			return finish(
				sendAction("help-roll", { leader: options.data, helperIds: allies }),
			);
		if (mode === "tag") {
			const partnerId = allies[0]!;
			return finish(
				sendAction("tag-team-start", {
					partnerId,
					initiator: options.data,
					attack: isTagAttack
						? { targetId: target, initiatorWeapon: weapon, partnerWeapon }
						: undefined,
					partner: {
						trait:
							allyTraits[partnerId] === "none"
								? undefined
								: allyTraits[partnerId],
					},
				}),
			);
		}
		finish(
			sendSessionCommand(request ? "check:request" : "check:perform", {
				characterId: character.characterId,
				skillKey: mode,
				hidden: gm && hidden,
				options: options.data,
			}),
		);
	}
	const contenders = characters.filter(
		(other) => other.characterId !== character.characterId,
	);
	return (
		<div className="space-y-3">
			{pending && !request && (
				<TagTeamChoice
					pending={pending}
					disabled={disabled}
					choose={(choice, damageType) =>
						finish(sendAction("tag-team-choose", { choice, damageType }))
					}
				/>
			)}
			<Select
				value={mode}
				onValueChange={(next) => {
					setMode(next);
					setAllies([]);
					setTarget("");
					setDifficulty("");
				}}
			>
				<SelectTrigger aria-label={t("daggerheart.roll.mode")}>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{modes.map((key) => (
						<SelectItem key={key} value={key}>
							{t(`daggerheart.roll.${key}`)}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{mode === "tag" && (
				<label className="flex items-center gap-2 text-body-medium">
					<Checkbox
						checked={tagAttack}
						onCheckedChange={(checked) => setTagAttack(checked === true)}
					/>
					{t("daggerheart.roll.tagAttack")}
				</label>
			)}
			{mode === "damage" ? (
				<Input
					aria-label={t("daggerheart.roll.damage")}
					placeholder="2d8+1"
					value={damage}
					onChange={(e) => setDamage(e.target.value)}
				/>
			) : isAdversary ? (
				<div className="grid grid-cols-2 gap-2">
					<TargetSelect
						targets={contenders.filter((other) => other.kind === "pc")}
						target={target}
						change={setTarget}
					/>
					<Input
						type="number"
						aria-label={t("daggerheart.roll.bonus")}
						placeholder={t("daggerheart.roll.bonus")}
						value={difficulty}
						onChange={(e) => setDifficulty(e.target.value)}
					/>
				</div>
			) : (
				<>
					{mode === "attack" || isTagAttack ? (
						<div className="grid grid-cols-2 gap-2">
							<WeaponSelect
								value={weapon}
								change={setWeapon}
								label={t("daggerheart.roll.weapon")}
							/>
							<TargetSelect
								targets={contenders}
								target={target}
								change={setTarget}
							/>
							{mode === "attack" && sheet?.multiclass && <Select value={spellcastSource} onValueChange={setSpellcastSource}>
								<SelectTrigger aria-label="施法属性来源"><SelectValue /></SelectTrigger>
								<SelectContent>
									<SelectItem value="auto">施法属性 · 自动</SelectItem>
									<SelectItem value="primary">施法属性 · 主子职</SelectItem>
									<SelectItem value="multiclass">施法属性 · 兼职子职</SelectItem>
								</SelectContent>
							</Select>}
							<div className="col-span-full">
								<AttackRangeHint actorId={character.characterId} targetId={target} choice={weapon === "secondary" ? sheet?.secondaryWeapon : sheet?.primaryWeapon} />
							</div>
						</div>
					) : (
						<div className="grid grid-cols-2 gap-2">
							<Select value={trait} onValueChange={setTrait}>
								<SelectTrigger aria-label={t("daggerheart.roll.trait")}>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="none">
										{t("daggerheart.roll.noTrait")}
									</SelectItem>
									{dh.TRAITS.map((key) => (
										<SelectItem key={key} value={key}>
											{traitLabel(key)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Input
								type="number"
								min={0}
								max={1000}
								aria-label={t("daggerheart.roll.difficulty")}
								placeholder={t("daggerheart.roll.difficulty")}
								value={difficulty}
								onChange={(e) => setDifficulty(e.target.value)}
							/>
						</div>
					)}
					<div className="grid grid-cols-2 gap-2">
						<label className="space-y-1 text-label-medium">
							{t("daggerheart.roll.advantage")}
							<NumberStepper
								min={0}
								max={20}
								label={t("daggerheart.roll.advantage")}
								value={advantage}
								onValueChange={setAdvantage}
							/>
						</label>
						<label className="space-y-1 text-label-medium">
							{t("daggerheart.roll.disadvantage")}
							<NumberStepper
								min={0}
								max={20}
								label={t("daggerheart.roll.disadvantage")}
								value={disadvantage}
								onValueChange={setDisadvantage}
							/>
						</label>
					</div>
					{Boolean(sheet?.experiences.length) && (
						<fieldset className="space-y-2">
							<legend>
								{t("daggerheart.roll.experienceCost", {
									count: experiences.length,
								})}
							</legend>
							{sheet?.experiences.map(({ id, name, modifier }) => (
								<label
									className="flex items-center gap-2 text-body-medium"
									key={id}
								>
									<Checkbox
										checked={experiences.includes(id)}
										onCheckedChange={(checked) =>
											setExperiences((previous) =>
												checked === true
													? [...previous, id]
													: previous.filter((value) => value !== id),
											)
										}
									/>
									<span>
										{name} ({modifier >= 0 ? "+" : ""}
										{modifier})
									</span>
								</label>
							))}
						</fieldset>
					)}
					{coordinated && (
						<fieldset className="space-y-2">
							<legend>
								{t(
									mode === "tag"
										? "daggerheart.roll.tagCost"
										: "daggerheart.roll.allies",
								)}
							</legend>
							{contenders
								.filter((other) => other.kind === "pc")
								.map((other) => {
									const id = other.characterId;
									const selected = allies.includes(id);
									return (
										<div className="flex items-center gap-2" key={id}>
											<label className="flex flex-1 items-center gap-2">
												<Checkbox
													checked={selected}
													onCheckedChange={(checked) =>
														setAllies((values) =>
															checked === true
																? mode === "tag"
																	? [id]
																	: [...values, id]
																: values.filter((value) => value !== id),
														)
													}
												/>
												{other.name}
											</label>
											{selected && isTagAttack && (
												<WeaponSelect
													value={partnerWeapon}
													change={setPartnerWeapon}
													label={t("daggerheart.roll.partnerWeapon")}
												/>
											)}
											{selected && !isTagAttack && mode !== "help" && (
												<Select
													value={allyTraits[id] ?? "none"}
													onValueChange={(value) =>
														setAllyTraits((values) => ({
															...values,
															[id]: value,
														}))
													}
												>
													<SelectTrigger
														aria-label={t("daggerheart.roll.trait")}
													>
														<SelectValue />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="none">
															{t("daggerheart.roll.noTrait")}
														</SelectItem>
														{dh.TRAITS.map((key) => (
															<SelectItem key={key} value={key}>
																{traitLabel(key)}
															</SelectItem>
														))}
													</SelectContent>
												</Select>
											)}
										</div>
									);
								})}
						</fieldset>
					)}
				</>
			)}
			{gm && onHiddenChange && (
				<HiddenRollSwitch
					checked={hidden}
					disabled={disabled}
					onCheckedChange={onHiddenChange}
				/>
			)}
			<Button type="button" disabled={blocked} onClick={submit}>
				{t(request ? "daggerheart.roll.request" : "daggerheart.roll.submit")}
			</Button>
		</div>
	);
}

function WeaponSelect({
	value,
	change,
	label,
}: {
	value: string;
	change(value: string): void;
	label: string;
}) {
	return (
		<Select value={value} onValueChange={change}>
			<SelectTrigger aria-label={label}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{["primary", "secondary"].map((key) => (
					<SelectItem key={key} value={key}>
						{t(`daggerheart.roll.${key}`)}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function TargetSelect({
	targets,
	target,
	change,
}: {
	targets: SnapshotCharacter[];
	target: string;
	change(value: string): void;
}) {
	return (
		<Select value={target} onValueChange={change}>
			<SelectTrigger aria-label={t("daggerheart.roll.target")}>
				<SelectValue placeholder={t("daggerheart.roll.target")} />
			</SelectTrigger>
			<SelectContent>
				{targets.map((other) => (
					<SelectItem key={other.characterId} value={other.characterId}>
						{other.name}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function TagTeamChoice({
	pending,
	choose,
	disabled,
}: {
	pending: dh.RuleState["pendingTagTeams"][string];
	choose(
		choice: "initiator" | "partner",
		damageType?: "physical" | "magic",
	): void;
	disabled: boolean;
}) {
	const [damageType, setDamageType] = useState<"physical" | "magic">(
		"physical",
	);
	const mixed =
		pending.damage &&
		pending.damage[0].damageType !== pending.damage[1].damageType;
	return (
		<fieldset className="space-y-2">
			<legend>{t("daggerheart.roll.tagTeam")}</legend>
			{mixed && (
				<Select
					value={damageType}
					onValueChange={(value) =>
						setDamageType(value === "magic" ? "magic" : "physical")
					}
				>
					<SelectTrigger aria-label={t("daggerheart.roll.damageType")}>
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						<SelectItem value="physical">
							{t("daggerheart.roll.physical")}
						</SelectItem>
						<SelectItem value="magic">{t("daggerheart.roll.magic")}</SelectItem>
					</SelectContent>
				</Select>
			)}
			{(["initiator", "partner"] as const).map((choice) => (
				<Button
					key={choice}
					type="button"
					variant="outline"
					disabled={disabled}
					onClick={() => choose(choice, mixed ? damageType : undefined)}
				>
					{t(`daggerheart.roll.${choice}`)} · {pending[choice].total} ·{" "}
					{t(`daggerheart.roll.${pending[choice].outcome}`)}
				</Button>
			))}
		</fieldset>
	);
}

export function DaggerheartDiceTray(props: RuleDiceTrayProps) {
	const character =
		props.character ??
		props.characters.find((item) => item.characterId === props.characterId);
	return props.active && character ? (
		<div className="space-y-3" key={character.characterId}>
			<Controls {...props} character={character} />
			<Accordion type="single" collapsible>
				<AccordionItem value="resources">
					<AccordionTrigger>
						{t("daggerheart.resources.title")}
					</AccordionTrigger>
					<AccordionContent>
						<ResourceControls
							character={character}
							characters={props.characters}
							gm={props.gm}
							ruleState={props.ruleState}
							onError={props.onError}
						/>
					</AccordionContent>
				</AccordionItem>
			</Accordion>
		</div>
	) : null;
}

export function DaggerheartCheckPanel({
	characters,
	onClose,
}: RuleCheckPanelProps) {
	const [id, setId] = useState("");
	const [error, setError] = useState("");
	const pcs = characters.filter((character) => character.kind === "pc");
	const target =
		pcs.find((character) => character.characterId === id) ?? pcs[0];
	return (
		<div className="space-y-3">
			{target && (
				<>
					<Select value={target.characterId} onValueChange={setId}>
						<SelectTrigger aria-label={t("daggerheart.roll.target")}>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{pcs.map((other) => (
								<SelectItem key={other.characterId} value={other.characterId}>
									{other.name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Controls
						key={target.characterId}
						character={target}
						characters={characters}
						gm
						hidden={false}
						disabled={false}
						request
						onError={setError}
						onSubmitted={onClose}
					/>
				</>
			)}
			{error && <p role="alert">{error}</p>}
		</div>
	);
}
