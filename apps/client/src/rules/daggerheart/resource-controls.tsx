import { daggerheart as dh, type SnapshotCharacter } from "@cogm/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NumberStepper } from "@/components/ui/number-stepper";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";

const label = (key: string) => t(`daggerheart.resources.${key}`);
type Send = (action: string, input: unknown) => void;

function Choice({
	name,
	value,
	options,
	change,
}: {
	name: string;
	value: string;
	options: readonly (string | { id: string; text: string })[];
	change(value: string): void;
}) {
	return (
		<Select value={value} onValueChange={change}>
			<SelectTrigger aria-label={label(name)}>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				<SelectGroup>
					{options.map((option) => {
						const id = typeof option === "string" ? option : option.id;
						return (
							<SelectItem key={id} value={id}>
								{typeof option === "string" ? label(option) : option.text}
							</SelectItem>
						);
					})}
				</SelectGroup>
			</SelectContent>
		</Select>
	);
}

function Toggle({
	name,
	checked,
	change,
}: {
	name: string;
	checked: boolean;
	change(value: boolean): void;
}) {
	return (
		<FieldLabel>
			<Checkbox
				checked={checked}
				onCheckedChange={(value) => change(value === true)}
			/>
			{label(name)}
		</FieldLabel>
	);
}

function DamageControls({
	state,
	gm,
	npc,
	send,
}: {
	state: dh.SessionState | null;
	gm: boolean;
	npc: boolean;
	send: Send;
}) {
	const [amount, setAmount] = useState("1");
	const [type, setType] = useState("physical");
	const [direct, setDirect] = useState(false);
	const [armor, setArmor] = useState(false);
	const [physical, setPhysical] = useState<string>(
		state?.defenses.physical ?? "normal",
	);
	const [magic, setMagic] = useState<string>(state?.defenses.magic ?? "normal");
	const armorAvailable =
		!npc && state !== null && state.armorSlotsUsed < state.armorSlots;
	return (
		<FieldGroup className="gap-3">
			<FieldGroup className="grid grid-cols-2 gap-2">
				<NumberStepper
					value={amount}
					onValueChange={setAmount}
					min={0}
					max={10000}
					label={label("amount")}
				/>
				<Choice
					name="type"
					options={dh.DamageType.options}
					value={type}
					change={setType}
				/>
			</FieldGroup>
			<Toggle name="direct" checked={direct} change={setDirect} />
			{armorAvailable && !direct && (
				<Toggle name="armor" checked={armor} change={setArmor} />
			)}
			<Button
				type="button"
				disabled={!/^\d+$/.test(amount) || Number(amount) > 10000}
				onClick={() =>
					send("apply-damage", {
						amount: Number(amount),
						type,
						direct,
						armor: armorAvailable && !direct && armor,
					})
				}
			>
				{label("apply-damage")}
			</Button>
			{gm && (
				<FieldSet className="gap-2">
					<FieldLegend>{label("defenses")}</FieldLegend>
					<FieldGroup className="grid grid-cols-2 gap-2">
						<Choice
							name="physical"
							value={physical}
							options={dh.Defense.options}
							change={setPhysical}
						/>
						<Choice
							name="magic"
							value={magic}
							options={dh.Defense.options}
							change={setMagic}
						/>
					</FieldGroup>
					<Button
						type="button"
						variant="outline"
						onClick={() => send("set-damage-defenses", { physical, magic })}
					>
						{label("saveDefenses")}
					</Button>
				</FieldSet>
			)}
		</FieldGroup>
	);
}

function StressControls({ gm, send }: { gm: boolean; send: Send }) {
	const [amount, setAmount] = useState("1");
	const valid =
		/^\d+$/.test(amount) && Number(amount) > 0 && Number(amount) <= 1000;
	return (
		<Field orientation="horizontal" className="flex-wrap items-center gap-2">
			<NumberStepper
				label={label("amount")}
				value={amount}
				onValueChange={setAmount}
				min={1}
				max={1000}
			/>
			<Button
				type="button"
				disabled={!valid}
				onClick={() => send("mark-stress", { amount: Number(amount) })}
			>
				{label("mark-stress")}
			</Button>
			{gm && (
				<Button
					type="button"
					variant="outline"
					disabled={!valid}
					onClick={() => send("clear-stress", { amount: Number(amount) })}
				>
					{label("clear-stress")}
				</Button>
			)}
		</Field>
	);
}

function Conditions({ send }: { send: Send }) {
	const [kind, setKind] = useState("standard");
	const [condition, setCondition] = useState("hidden");
	const [name, setName] = useState("");
	const value = kind === "standard" ? condition : name.trim();
	return (
		<FieldGroup className="gap-3">
			<FieldGroup className="grid grid-cols-2 gap-2">
				<Choice
					name="condition"
					options={["standard", "temporary", "custom"]}
					value={kind}
					change={setKind}
				/>
				{kind === "standard" ? (
					<Choice
						name="conditionName"
						options={dh.Condition.options.map((id) => ({
							id,
							text: t(`daggerheart.condition.${id}`),
						}))}
						value={condition}
						change={setCondition}
					/>
				) : (
					<Input
						aria-label={label("conditionName")}
						value={name}
						maxLength={200}
						onChange={(event) => setName(event.target.value)}
					/>
				)}
			</FieldGroup>
			<Field orientation="horizontal" className="flex-wrap gap-2">
				<Button
					type="button"
					disabled={!value}
					onClick={() =>
						send("condition", { kind, condition: value, active: true })
					}
				>
					{label("applyCondition")}
				</Button>
				<Button
					type="button"
					variant="outline"
					disabled={!value}
					onClick={() =>
						send("condition", { kind, condition: value, active: false })
					}
				>
					{label("clearCondition")}
				</Button>
			</Field>
		</FieldGroup>
	);
}

type Move = dh.RestPlan["moves"][number];
function RestMoveFields({
	move,
	change,
	kind,
	allies,
	index,
}: {
	move: Move;
	change(move: Move): void;
	kind: string;
	allies: SnapshotCharacter[];
	index: number;
}) {
	function choose(value: string) {
		const parsed = dh.DowntimeMove.safeParse({ move: value });
		if (value === "project") change({ move: "project", note: "" });
		else if (parsed.success) change(parsed.data);
	}
	return (
		<FieldSet className="gap-2">
			<FieldLegend>
				{t("daggerheart.resources.moveNumber", { number: index + 1 })}
			</FieldLegend>
			<Choice
				name="move"
				value={move.move}
				options={[
					"heal",
					"clearStress",
					"repair",
					"prepare",
					...(kind === "long" ? ["project"] : []),
				]}
				change={choose}
			/>
			{(move.move === "heal" || move.move === "repair") && (
				<Choice
					name="target"
					value={move.targetId ?? "self"}
					options={[
						{ id: "self", text: label("self") },
						...allies.map(({ characterId, name }) => ({
							id: characterId,
							text: name,
						})),
					]}
					change={(target) =>
						change({
							...move,
							targetId: target === "self" ? undefined : target,
						})
					}
				/>
			)}
			{move.move === "prepare" && (
				<Toggle
					name="together"
					checked={move.together}
					change={(together) => change({ ...move, together })}
				/>
			)}
			{(move.move === "project" || move.move === "prepare") && (
				<Textarea
					value={move.note ?? ""}
					maxLength={500}
					rows={2}
					aria-label={label("note")}
					onChange={(event) => change({ ...move, note: event.target.value })}
				/>
			)}
		</FieldSet>
	);
}

function RestControls({
	character,
	characters,
	state,
	ruleState,
	gm,
	send,
}: {
	character: SnapshotCharacter;
	characters: SnapshotCharacter[];
	state: dh.SessionState | null;
	ruleState: unknown;
	gm: boolean;
	send: Send;
}) {
	const [kind, setKind] = useState("short");
	const [first, setFirst] = useState<Move>({ move: "heal" });
	const [second, setSecond] = useState<Move>({ move: "clearStress" });
	const [interrupted, setInterrupted] = useState(false);
	const [loadout, setLoadout] = useState<string[] | undefined>();
	const current = dh.RuleState.safeParse(ruleState ?? {});
	const parsedSheet = dh.CharacterSheet.safeParse(character.sheet);
	const sheet = parsedSheet.success ? parsedSheet.data : null;
	const names = Object.fromEntries(
		(["loadout", "vault"] as const).flatMap((location) =>
			(sheet?.domainCards[location] ?? []).map((card) => [
				dh.domainCardKey(card),
				"custom" in card ? card.custom.name : card.entryId,
			]),
		),
	);
	const cards = Object.entries(state?.domainCardStatus ?? {});
	const equipped =
		loadout ??
		cards.filter(([, card]) => card.location === "loadout").map(([id]) => id);
	const parsed = dh.RestPlan.safeParse({
		kind,
		moves: [first, second],
		loadout,
	});
	const allies = characters.filter(
		(other) =>
			other.kind === "pc" && other.characterId !== character.characterId,
	);
	const alreadyPlanned =
		current.success &&
		current.data.restPlans[character.characterId]?.kind === kind;
	const needsLongRest =
		kind === "short" && current.success && current.data.shortRests >= 3;
	const status = state?.deathStatus;
	const canPlan =
		character.kind === "pc" &&
		(status === undefined
			? !state || state.hpMarked < state.hpSlots
			: status === "active");
	return (
		<FieldGroup className="gap-3">
			<Choice
				name="rest"
				value={kind}
				options={dh.RestKind.options}
				change={(value) => {
					setKind(value);
					if (value === "short" && first.move === "project")
						setFirst({ move: "heal" });
					if (value === "short" && second.move === "project")
						setSecond({ move: "clearStress" });
				}}
			/>
			{needsLongRest && <p>{label("needsLongRest")}</p>}
			{canPlan && (
				<>
					<FieldGroup className="grid gap-3 sm:grid-cols-2">
						<RestMoveFields
							index={0}
							move={first}
							change={setFirst}
							kind={kind}
							allies={allies}
						/>
						<RestMoveFields
							index={1}
							move={second}
							change={setSecond}
							kind={kind}
							allies={allies}
						/>
					</FieldGroup>
					{cards.length > 0 && (
						<FieldSet className="gap-2">
							<FieldLegend>{label("loadout")}</FieldLegend>
							{cards.map(([id]) => (
								<FieldLabel key={id}>
									<Checkbox
										checked={equipped.includes(id)}
										disabled={!equipped.includes(id) && equipped.length >= 5}
										onCheckedChange={(checked) =>
											setLoadout(
												checked === true
													? [...equipped, id]
													: equipped.filter((key) => key !== id),
											)
										}
									/>
									{names[id] ?? id}
								</FieldLabel>
							))}
						</FieldSet>
					)}
					<Button
						type="button"
						disabled={!parsed.success || needsLongRest}
						onClick={() => parsed.success && send("rest-plan", parsed.data)}
					>
						{label(alreadyPlanned ? "updatePlan" : "rest-plan")}
					</Button>
				</>
			)}
			{gm && (
				<FieldSet className="gap-2">
					<FieldLegend>{label("partyRest")}</FieldLegend>
					<Toggle
						name="interrupted"
						checked={interrupted}
						change={setInterrupted}
					/>
					<Button
						type="button"
						variant="outline"
						disabled={needsLongRest}
						onClick={() => send("rest-resolve", { kind, interrupted })}
					>
						{label("rest-resolve")}
					</Button>
				</FieldSet>
			)}
		</FieldGroup>
	);
}

function DeathControls({
	state,
	gm,
	send,
}: {
	state: dh.SessionState;
	gm: boolean;
	send: Send;
}) {
	const [move, setMove] = useState<string>("avoidDeath");
	const [note, setNote] = useState("");
	const [pickedHp, setPickedHp] = useState<string | null>(null);
	if (state.pendingRiskRecovery) {
		const { hopeDie, fearDie } = state.pendingRiskRecovery;
		const total = Math.min(hopeDie, state.hpMarked + state.stressMarked);
		const min = Math.max(0, total - state.stressMarked);
		const max = Math.min(total, state.hpMarked);
		const hp = pickedHp ?? String(max);
		const stress = total - Number(hp);
		return (
			<FieldGroup className="gap-2">
				<p>
					{t("daggerheart.resources.riskDice", {
						hope: hopeDie,
						fear: fearDie,
						total,
					})}
				</p>
				<NumberStepper
					value={hp}
					onValueChange={setPickedHp}
					min={min}
					max={max}
					label={label("heal")}
				/>
				<p>
					{label("clearStress")} {stress}
				</p>
				<Button
					type="button"
					disabled={!/^\d+$/.test(hp) || Number(hp) < min || Number(hp) > max}
					onClick={() => send("risk-recovery", { hp: Number(hp), stress })}
				>
					{label("risk-recovery")}
				</Button>
			</FieldGroup>
		);
	}
	return (
		<FieldGroup className="gap-2">
			<Choice
				name="death-move"
				options={gm ? dh.DeathMove.options : ["avoidDeath", "riskItAll"]}
				value={move}
				change={setMove}
			/>
			{move === "blazeOfGlory" && (
				<Textarea
					value={note}
					maxLength={500}
					rows={2}
					aria-label={label("finalAction")}
					onChange={(event) => setNote(event.target.value)}
				/>
			)}
			<Button
				type="button"
				disabled={move === "blazeOfGlory" && !note.trim()}
				onClick={() =>
					send("death-move", { move, note: note.trim() || undefined })
				}
			>
				{label("death-move")}
			</Button>
		</FieldGroup>
	);
}

export function ResourceControls({
	character,
	characters,
	gm,
	ruleState,
	onError,
}: {
	character: SnapshotCharacter;
	characters: SnapshotCharacter[];
	gm: boolean;
	ruleState: unknown;
	onError(message: string): void;
}) {
	const [section, setSection] = useState("damage");
	const parsed = dh.SessionState.safeParse(character.state);
	const state = parsed.success ? parsed.data : null;
	const canDie =
		character.kind === "pc" &&
		state &&
		(state.deathStatus === "fallen" ||
			(state.deathStatus === undefined && state.hpMarked === state.hpSlots));
	const sections = [
		"damage",
		"stress",
		"condition",
		...(character.kind === "pc" || gm ? ["rest"] : []),
		...(canDie ? ["death-move"] : []),
	];
	const active = sections.includes(section) ? section : "damage";
	function send(action: string, input: unknown) {
		const parsed = dh.ResourceAction.safeParse({ action, input });
		if (!parsed.success) return onError(label("invalid"));
		if (
			!sendSessionCommand("rule:action", {
				...parsed.data,
				characterId: character.characterId,
			})
		)
			onError(t("chat.notConnected"));
	}
	const parsedRule = dh.RuleState.safeParse(ruleState ?? {});
	return (
		<section className="flex flex-col gap-3" aria-label={label("title")}>
			<Choice
				name="title"
				value={active}
				options={sections}
				change={setSection}
			/>
			{active === "damage" && (
				<>
					<DamageControls
						state={state}
						gm={gm}
						npc={character.kind === "npc"}
						send={send}
					/>
					{gm && (
						<Toggle
							name="massive"
							checked={parsedRule.success && parsedRule.data.massiveDamage}
							change={(massiveDamage) =>
								send("set-damage-variant", { massiveDamage })
							}
						/>
					)}
				</>
			)}
			{active === "stress" && <StressControls gm={gm} send={send} />}
			{active === "condition" && <Conditions send={send} />}
			{active === "rest" && (
				<RestControls
					character={character}
					characters={characters}
					state={state}
					ruleState={ruleState}
					gm={gm}
					send={send}
				/>
			)}
			{active === "death-move" && canDie && (
				<DeathControls state={state} gm={gm} send={send} />
			)}
		</section>
	);
}
