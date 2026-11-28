import {
	daggerheart as dh,
	mapSceneSize,
	type CharacterDto,
	type ContentEntryDto,
	type SnapshotCharacter,
} from "@cogm/shared";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { searchContentEntries } from "@/features/content-library/content-api";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { usePlayStore } from "@/stores/play-store";
import { SelectField, sendTool, toolLabel } from "./gm-ui";
import { mapTargets, SheetActivities } from "./activities";

function matches(character: SnapshotCharacter, entry: ContentEntryDto) {
	const sheet = dh.CharacterSheet.safeParse(character.sheet);
	const source = sheet.success ? sheet.data.adversary : null;
	return (
		character.kind === "npc" &&
		source &&
		"packId" in source &&
		source.packId === entry.packId &&
		source.entryId === entry.entryId
	);
}

function AdversaryActions({
	entry,
	card,
	characters,
	selected,
	select,
}: {
	entry: ContentEntryDto;
	card: ReturnType<typeof dh.AdversaryEntry.parse>;
	characters: SnapshotCharacter[];
	selected: string;
	select(value: string): void;
}) {
	const mapScene = usePlayStore((state) => state.mapScene);
	const sessionId = usePlayStore((state) => state.sessionId);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const [targetId, setTarget] = useState("");
	const [damage, setDamage] = useState("1");
	const [type, setType] = useState<string>("physical");
	const sources = useRef<{ stage?: string; map?: string }>({});
	const instances = characters.filter((character) => matches(character, entry));
	const targets = characters.filter((character) => character.kind === "pc");
	const instanceId = instances.some(
		(character) => character.characterId === selected,
	)
		? selected
		: instances[0]?.characterId;
	const stats = dh.PublicSessionState.safeParse(
		instances.find((character) => character.characterId === instanceId)?.state,
	);
	async function spawn() {
		if (!sessionId || pending) return;
		setPending(true);
		setError("");
		const kind = mapScene ? "map" : "stage";
		try {
			let id = sources.current[kind];
			if (!id) {
				const created = await api<CharacterDto>("/gm/characters", {
					method: "POST",
					body: JSON.stringify({
						ruleId: "daggerheart",
						name: entry.name,
						kind: "npc",
						background: "",
						sheetData: {
							adversary: { packId: entry.packId, entryId: entry.entryId },
							evasion: card.difficulty,
							hpSlots: card.hp,
							stressSlots: card.stress,
							startingHope: 0,
						},
					}),
				});
				id = created.id;
				sources.current[kind] = id;
			}
			if (mapScene) {
				const { SessionSceneDocStore } =
					await import("@/features/map/store/session-scene-doc-store");
				if (usePlayStore.getState().mapScene?.id !== mapScene.id)
					throw new Error(toolLabel("sceneChanged"));
				const { width, height } = mapSceneSize(mapScene.config);
				const size = mapScene.config.grid.size;
				const store = new SessionSceneDocStore();
				await store
					.create("tokens", [
						{
							x: Math.max(0, (width - size) / 2),
							y: Math.max(0, (height - size) / 2),
							spawn: { characterId: id },
							disposition: "hostile",
							bars: ["hpMarked", "stressMarked"],
						},
					])
					.finally(() => store.dispose());
			} else {
				await api(`/gm/sessions/${encodeURIComponent(sessionId)}/npcs`, {
					method: "POST",
					body: JSON.stringify({ characterId: id }),
				});
				delete sources.current.stage;
				select(id);
			}
		} catch (cause) {
			setError(errorText(cause, "daggerheart.gm.spawnFailed"));
		} finally {
			setPending(false);
		}
	}
	return (
		<FieldSet className="gap-2">
			<FieldLegend>{toolLabel("instances")}</FieldLegend>
			<Button
				type="button"
				variant="outline"
				disabled={pending || !sessionId}
				onClick={() => void spawn()}
			>
				{toolLabel(mapScene ? "spawnToken" : "spawnNpc")}
			</Button>
			{error && <p role="alert">{error}</p>}
			{instanceId && (
				<>
					<SelectField
						name={toolLabel("instance")}
						value={instanceId}
						change={select}
						options={instances.map(({ characterId, name }, index) => ({
							id: characterId,
							title: `${name} · ${index + 1}`,
						}))}
					/>
					{stats.success && (
						<p>
							{t("daggerheart.state.hpMarked")} {stats.data.hpMarked ?? 0}/
							{stats.data.hpSlots ?? card.hp} ·{" "}
							{t("daggerheart.state.stressMarked")}{" "}
							{stats.data.stressMarked ?? 0}/
							{stats.data.stressSlots ?? card.stress}
						</p>
					)}
					<FieldGroup className="grid grid-cols-2 gap-2">
						<SelectField
							name={toolLabel("target")}
							value={targetId}
							change={setTarget}
							options={targets.map(({ characterId, name }) => ({
								id: characterId,
								title: name,
							}))}
						/>
						<Button
							type="button"
							disabled={
								!targets.some((target) => target.characterId === targetId)
							}
							onClick={() =>
								sendTool(
									"adversary-attack",
									{ targetId, bonus: card.attackModifier },
									instanceId,
								)
							}
						>
							{toolLabel("attack")}
						</Button>
						<Input
							type="number"
							min={0}
							max={10000}
							aria-label={toolLabel("damage")}
							value={damage}
							onChange={(event) => setDamage(event.target.value)}
						/>
						<SelectField
							name={toolLabel("damageType")}
							value={type}
							change={setType}
							options={dh.DamageType.options}
						/>
						<Button
							type="button"
							disabled={!/^\d+$/.test(damage) || Number(damage) > 10000}
							onClick={() =>
								sendTool(
									"apply-damage",
									{ amount: Number(damage), type },
									instanceId,
								)
							}
						>
							{toolLabel("markHp")}
						</Button>
						<Button
							type="button"
							variant="outline"
							onClick={() => sendTool("mark-stress", { amount: 1 }, instanceId)}
						>
							{toolLabel("markStress")}
						</Button>
					</FieldGroup>
				</>
			)}
		</FieldSet>
	);
}

function CardDetails({
	entry,
	characters,
}: {
	entry: ContentEntryDto;
	characters: SnapshotCharacter[];
}) {
	const [selected, select] = useState("");
	const adversary =
		entry.type === "adversary" ? dh.AdversaryEntry.safeParse(entry.data) : null;
	const environment =
		entry.type === "environment"
			? dh.EnvironmentEntry.safeParse(entry.data)
			: null;
	const card = adversary?.success
		? adversary.data
		: environment?.success
			? environment.data
			: null;
	if (!card) return null;
	const actor = characters.find(
		(character) =>
			character.characterId === selected && matches(character, entry),
	);
	const instance =
		actor ?? characters.find((character) => matches(character, entry));
	return (
		<section className="flex flex-col gap-3">
			<h3 className="text-title-medium">{entry.name}</h3>
			<p>
				{toolLabel("tier")} {card.tier} · {toolLabel("difficulty")}{" "}
				{card.difficulty ?? "—"}
			</p>
			{adversary?.success && (
				<p>
					HP {adversary.data.hp} · {t("daggerheart.state.stressMarked")}{" "}
					{adversary.data.stress} · {toolLabel("thresholds")}{" "}
					{adversary.data.thresholds?.major ?? "—"} /{" "}
					{adversary.data.thresholds?.severe ?? "—"}
				</p>
			)}
			{card.description && (
				<p className="whitespace-pre-wrap text-body-medium">
					{card.description}
				</p>
			)}
			{adversary?.success && (
				<AdversaryActions
					entry={entry}
					card={adversary.data}
					characters={characters}
					selected={selected}
					select={select}
				/>
			)}
			{card.features.map((feature) => {
				function useFeature(activityId?: string) {
					if (instance && entry.type === "adversary") {
						sendTool(
							"use-activity",
							{
								source: { kind: "adversary" },
								featureId: feature.id,
								activityId,
								targetIds: mapTargets(),
							},
							instance.characterId,
						);
						return;
					}
					sendTool(
						"use-gm-feature",
						{
							entry: { packId: entry.packId, entryId: entry.entryId },
							type: entry.type,
							featureId: feature.id,
							activityId,
						},
						actor?.characterId,
					);
				}
				return (
					<FieldSet key={feature.id} className="gap-2">
						<FieldLegend>{feature.name}</FieldLegend>
						{feature.description && (
							<p className="whitespace-pre-wrap text-body-medium">
								{feature.description}
							</p>
						)}
						<div className="flex flex-wrap gap-2">
							{feature.activities.length === 0 && (
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => useFeature()}
								>
									{toolLabel("use")}
									{feature.fearCost > 0
										? ` · ${t("daggerheart.fear")} ${feature.fearCost}`
										: ""}
								</Button>
							)}
							{feature.activities.map((activity) => (
								<Button
									key={activity.id}
									type="button"
									variant="outline"
									size="sm"
									onClick={() => useFeature(activity.id)}
								>
									{activity.name}
									{(activity.cost?.fear ?? feature.fearCost) > 0
										? ` · ${t("daggerheart.fear")} ${activity.cost?.fear ?? feature.fearCost}`
										: ""}
								</Button>
							))}
						</div>
					</FieldSet>
				);
			})}
			{instance && (
				<SheetActivities character={instance} characters={characters} />
			)}
		</section>
	);
}

function entryKey(entry: ContentEntryDto) {
	return `${entry.packId}/${entry.entryId}`;
}

export function GmCards({ characters }: { characters: SnapshotCharacter[] }) {
	const [type, setType] = useState("adversary");
	const [query, setQuery] = useState("");
	const [entries, setEntries] = useState<ContentEntryDto[]>([]);
	const [cursor, setCursor] = useState<string | null>(null);
	const [selected, select] = useState("");
	const [busy, setBusy] = useState(true);
	const [error, setError] = useState("");
	const request = useRef(0);
	useEffect(() => {
		const generation = ++request.current;
		setBusy(true);
		setError("");
		setEntries([]);
		setCursor(null);
		select("");
		void searchContentEntries({ ruleId: "daggerheart", type, q: query })
			.then((result) => {
				if (request.current !== generation) return;
				setEntries(result.items);
				setCursor(result.nextCursor);
			})
			.catch((cause) => {
				if (request.current === generation)
					setError(errorText(cause, "daggerheart.gm.cardError"));
			})
			.finally(() => {
				if (request.current === generation) setBusy(false);
			});
		return () => {
			request.current++;
		};
	}, [type, query]);
	async function more() {
		if (!cursor || busy) return;
		const generation = request.current;
		setBusy(true);
		try {
			const result = await searchContentEntries({
				ruleId: "daggerheart",
				type,
				q: query,
				cursor,
			});
			if (generation !== request.current) return;
			setEntries((previous) => [...previous, ...result.items]);
			setCursor(result.nextCursor);
		} catch (cause) {
			if (generation === request.current)
				setError(errorText(cause, "daggerheart.gm.cardError"));
		} finally {
			if (generation === request.current) setBusy(false);
		}
	}
	const card =
		entries.find((entry) => entryKey(entry) === selected) ?? entries[0];
	return (
		<FieldGroup className="gap-3">
			<SelectField
				name={toolLabel("cards")}
				value={type}
				change={setType}
				options={["adversary", "environment"]}
			/>
			<Input
				aria-label={toolLabel("search")}
				placeholder={toolLabel("search")}
				value={query}
				onChange={(event) => setQuery(event.target.value)}
			/>
			{error && <p role="alert">{error}</p>}
			{busy && !entries.length && <p>{t("common.loading")}</p>}
			{!busy && !error && !entries.length && (
				<p>{toolLabel(query.trim() ? "noMatches" : "noCards")}</p>
			)}
			{card && (
				<SelectField
					name={toolLabel("card")}
					value={entryKey(card)}
					change={select}
					options={entries.map((entry) => ({
						id: entryKey(entry),
						title: entry.name,
					}))}
				/>
			)}
			{cursor && (
				<Button
					type="button"
					variant="outline"
					disabled={busy}
					onClick={() => void more()}
				>
					{toolLabel("more")}
				</Button>
			)}
			{card && (
				<CardDetails
					key={entryKey(card)}
					entry={card}
					characters={characters}
				/>
			)}
		</FieldGroup>
	);
}
