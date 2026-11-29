import { daggerheart as dh, type SnapshotCharacter } from "@cogm/shared";
import { Fragment, useState } from "react";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldLabel } from "@/components/ui/field";
import { fetchContentEntry } from "@/features/content-library/content-api";
import { getActiveMapSession } from "@/features/map/active-session";
import { t } from "@/i18n";
import { sendTool, SelectField } from "./gm-ui";

export function mapTargets() {
	const session = getActiveMapSession();
	if (!session) return [];
	const ids = new Set(session.engine.getTargets());
	return [
		...new Set(
			session.store
				.getDocs("tokens")
				.flatMap((token) =>
					ids.has(token.id) && token.characterId ? [token.characterId] : [],
				),
		),
	];
}

type Source = ReturnType<typeof dh.ActivitySource.parse>;
type Entry = {
	description: string;
	activities: ReturnType<typeof dh.Activity.parse>[];
	effects: unknown[];
	features?: ReturnType<typeof dh.Feature.parse>[];
	hopeFeature?: ReturnType<typeof dh.Feature.parse>;
	foundation?: ReturnType<typeof dh.Feature.parse>[];
	specialization?: ReturnType<typeof dh.Feature.parse>[];
	mastery?: ReturnType<typeof dh.Feature.parse>[];
};
type Choice = dh.EntryReference | { custom: { name: string; data: unknown } };
type RecordSource = {
	source: Source;
	type: keyof typeof dh.contentEntrySchemas;
	choice: Choice;
	feature?: string;
	location?: "loadout" | "vault";
};
const label = (key: string) => t(`daggerheart.activities.${key}`);

export function SheetActivities({
	character,
	characters,
}: {
	character: SnapshotCharacter;
	characters: SnapshotCharacter[];
}) {
	const [manual, setManual] = useState<string[]>([]);
	const [data, setData] = useState<
		Record<string, { name: string; entry: Entry } | null>
	>({});
	const [swap, setSwap] = useState("");
	const sheet = dh.CharacterSheet.safeParse(character.sheet);
	const state = dh.SessionState.safeParse(character.state);
	if (!sheet.success) return null;
	const sources: RecordSource[] = [];
	for (const kind of [
		"class",
		"subclass",
		"community",
		"adversary",
	] as const) {
		const choice = sheet.data[kind];
		if (choice) sources.push({ source: { kind }, type: kind, choice });
	}
	if (sheet.data.multiclass) {
		for (const kind of ["class", "subclass"] as const) {
			sources.push({
				source: { kind, multiclass: true },
				type: kind,
				choice: sheet.data.multiclass[kind],
			});
		}
	}
	sheet.data.ancestry.forEach(({ entry, featureId }, index) =>
		sources.push({
			source: { kind: "ancestry", index },
			type: "ancestry",
			choice: entry,
			feature: featureId,
		}),
	);
	sheet.data.inventory.forEach(({ item }, index) =>
		sources.push({
			source: { kind: "inventory", index },
			type: item.type,
			choice: item.entry,
		}),
	);
	for (const location of ["loadout", "vault"] as const) {
		for (const choice of sheet.data.domainCards[location]) {
			const key = dh.domainCardKey(choice);
			sources.push({
				source: { kind: "domainCard", key },
				type: "domainCard",
				choice,
				location: state.success
					? (state.data.domainCardStatus[key]?.location ?? location)
					: location,
			});
		}
	}
	const ordered = [
		...sources.filter((record) => record.location === "loadout"),
		...sources.filter((record) => record.location === "vault"),
		...sources.filter((record) => !record.location),
	];
	if (!sources.length) return null;
	async function load(id: string, record: RecordSource) {
		const { choice } = record;
		try {
			const source =
				"custom" in choice
					? choice.custom
					: await fetchContentEntry(choice.packId, choice.entryId);
			const entry = dh.contentEntrySchemas[record.type].parse(
				source.data,
			) as Entry;
			setData((previous) => ({
				...previous,
				[id]: { name: source.name, entry },
			}));
		} catch {
			setData((previous) => ({ ...previous, [id]: null }));
		}
	}
	return (
		<Accordion type="single" collapsible>
			<AccordionItem value="activities">
				<AccordionTrigger>{label("title")}</AccordionTrigger>
				<AccordionContent>
					<div className="flex flex-col gap-3">
						<p>{label("targetHelp")}</p>
						<div className="flex flex-wrap gap-2">
							{characters.map((target) => (
								<FieldLabel key={target.characterId}>
									<Checkbox
										checked={manual.includes(target.characterId)}
										onCheckedChange={(checked) =>
											setManual((previous) =>
												checked === true
													? [...previous, target.characterId]
													: previous.filter(
															(id) => id !== target.characterId,
														),
											)
										}
									/>
									{target.name}
								</FieldLabel>
							))}
						</div>
						{state.success && (
							<label className="flex items-center gap-2">
								{label("replace")}
								<SelectField
									name={label("replace")}
									value={swap || "none"}
									change={(value) => setSwap(value === "none" ? "" : value)}
									options={[
										{ id: "none", title: label("none") },
										...Object.entries(state.data.domainCardStatus)
											.filter(([, card]) => card.location === "loadout")
											.map(([key]) => ({ id: key, title: key })),
									]}
								/>
							</label>
						)}
						{ordered.map((record, index) => {
							const id = JSON.stringify(record.source);
							const loaded = data[id];
							const fallback =
								"custom" in record.choice
									? record.choice.custom.name
									: record.choice.entryId;
							const use = (featureId?: string, activityId?: string) =>
								sendTool(
									"use-activity",
									{
										source: record.source,
										featureId,
										activityId,
										targetIds: manual.length ? manual : mapTargets(),
									},
									character.characterId,
								);
							const entry = loaded?.entry;
							const features = entry
								? [
										...(entry.features ?? []),
										...(entry.foundation ?? []),
										...(record.source.kind === "subclass" &&
										!record.source.multiclass &&
										sheet.data.subclassRank !== "foundation"
											? (entry.specialization ?? [])
											: []),
										...(record.source.kind === "subclass" &&
										!record.source.multiclass &&
										sheet.data.subclassRank === "mastery"
											? (entry.mastery ?? [])
											: []),
										...(entry.hopeFeature &&
										!(
											record.source.kind === "class" &&
											record.source.multiclass
										)
											? [entry.hopeFeature]
											: []),
									].filter(
										(feature) =>
											!record.feature || record.feature === feature.id,
									)
								: [];
							const cardKey =
								record.source.kind === "domainCard" ? record.source.key : "";
							function buttons(
								item: Entry,
								name: string,
								featureId?: string,
							) {
								return (
									<div className="flex flex-col gap-2">
										{item.description && (
											<p className="whitespace-pre-wrap">
												{item.description}
											</p>
										)}
										<div className="flex flex-wrap gap-2">
											{item.activities.length ? (
												item.activities.map((activity) => (
													<Button
														key={activity.id}
														type="button"
														size="sm"
														onClick={() => use(featureId, activity.id)}
													>
														{activity.name}
													</Button>
												))
											) : (
												<Button
													type="button"
													size="sm"
													variant="outline"
													onClick={() => use(featureId)}
												>
													{label("use")} · {name}
												</Button>
											)}
										</div>
									</div>
								);
							}
							return (
								<Fragment key={id}>
									{(index === 0 ||
										ordered[index - 1]?.location !== record.location) && (
										<h3 className="text-title-small">
											{label(record.location ?? "features")}
										</h3>
									)}
									<section className="flex flex-col gap-2">
										{!entry ? (
											<Button
												type="button"
												variant="outline"
												onClick={() => void load(id, record)}
											>
												{fallback}
											</Button>
										) : (
											<h4 className="text-title-small">{loaded.name}</h4>
										)}
										{loaded === null && <p>{label("unavailable")}</p>}
										{record.location === "vault" ? (
											<Button
												type="button"
												variant="outline"
												onClick={() =>
													sendTool(
														"recall-domain-card",
														{ key: cardKey, replace: swap || undefined },
														character.characterId,
													)
												}
											>
												{label("recall")} · {loaded?.name ?? fallback}
											</Button>
										) : (
											entry && (
												<>
													{!record.feature &&
														(entry.activities.length > 0 ||
															entry.effects.length > 0 ||
															features.length === 0) &&
														buttons(entry, loaded.name)}
													{features.map((feature) => (
														<section key={feature.id}>
															<strong>{feature.name}</strong>
															{buttons(feature, feature.name, feature.id)}
														</section>
													))}
												</>
											)
										)}
									</section>
								</Fragment>
							);
						})}
					</div>
				</AccordionContent>
			</AccordionItem>
		</Accordion>
	);
}
