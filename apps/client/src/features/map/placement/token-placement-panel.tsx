import type { CharacterDto, SnapshotCharacter } from "@cogm/shared";
import { Plus, Search, UserPlus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { t, useI18nVersion } from "@/i18n";
import { fetchAllPages, mediaVariantUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useExternalList } from "../host/use-external-list";
import type { MapSession } from "../map-session";
import { parsePrototypeToken, type PlacementSource } from "../tokens/placement";
import {
	encodeTokenSource,
	linkedSource,
	placeToken,
	TOKEN_SOURCE_MIME,
} from "../tokens/placement-actions";

interface PlacementEntry {
	key: string;
	name: string;
	image: string | null;
	badge: string;
	onMap: boolean;
	source: PlacementSource;
}

function sessionEntries(
	characters: readonly SnapshotCharacter[],
	onMapCharacterIds: ReadonlySet<string>,
	instanceCharacterIds: ReadonlySet<string>,
): PlacementEntry[] {
	return characters
		.filter((character) => !instanceCharacterIds.has(character.characterId))
		.map((character) => {
			const source = linkedSource(character);
			return {
				key: `session:${character.characterId}`,
				name: character.name,
				image:
					source.kind === "linked" && source.img
						? mediaVariantUrl(source.img, "thumb")
						: null,
				badge: t("map.place.linked"),
				onMap: onMapCharacterIds.has(character.characterId),
				source,
			};
		});
}

/**
 * 放置 token 面板（GM）：列出团内人物（关联 token）与 NPC 资料库（每次放置生成独立实例）。
 * 点「放置」落在当前视野中央（已占用的格子会错开），也可把条目拖到地图上直接落点。
 * 自成一体，只依赖 `MapSession`（数据来源由 `session.host.tokens` 注入：团内是 play store 里的人物，
 * 模组编辑器没有团内人物、并把本模组关联的 NPC 置顶），任务 10 的 GM 工具栏可以直接复用。
 */
export function TokenPlacementPanel({
	session,
	className,
}: {
	session: MapSession;
	className?: string;
}) {
	useI18nVersion();
	const { sessionCharacters, moduleId } = session.host.tokens;
	const characters = useExternalList(sessionCharacters);
	const ruleId = session.host.getRuleId();
	const isModule = session.host.kind === "module";
	const [library, setLibrary] = useState<CharacterDto[] | null>(null);
	const [moduleNpcIds, setModuleNpcIds] = useState<ReadonlySet<string>>(
		() => new Set(),
	);
	const [query, setQuery] = useState("");
	const [pending, setPending] = useState<string | null>(null);
	const [docsVersion, setDocsVersion] = useState(0);

	useEffect(
		() =>
			session.store.subscribe((change) => {
				if (change.type === "docs" && change.collection === "tokens") {
					setDocsVersion((current) => current + 1);
				}
			}),
		[session],
	);

	useEffect(() => {
		let cancelled = false;
		const linked = moduleId
			? fetchAllPages<CharacterDto>(
					`/gm/modules/${encodeURIComponent(moduleId)}/characters`,
				)
			: Promise.resolve<CharacterDto[]>([]);
		void Promise.all([fetchAllPages<CharacterDto>("/gm/characters"), linked])
			.then(([items, linkedItems]) => {
				if (!cancelled) {
					setModuleNpcIds(new Set(linkedItems.map((item) => item.id)));
					setLibrary(items);
				}
			})
			.catch((error) => {
				if (!cancelled) {
					setLibrary([]);
					toast.error(errorText(error, "map.place.loadFailed"));
				}
			});
		return () => {
			cancelled = true;
		};
	}, [moduleId]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: docsVersion 代表 token 文档有更新
	const { onMap, instances } = useMemo(() => {
		const onMapIds = new Set<string>();
		const instanceIds = new Set<string>();
		for (const token of session.store.getDocs("tokens")) {
			if (token.characterId) {
				onMapIds.add(token.characterId);
				if (!token.linked) {
					instanceIds.add(token.characterId);
				}
			}
		}
		return { onMap: onMapIds, instances: instanceIds };
	}, [session, docsVersion]);

	const keyword = query.trim().toLowerCase();
	const matches = (name: string) =>
		keyword === "" || name.toLowerCase().includes(keyword);

	const sessionList = useMemo(
		() =>
			sessionEntries(characters, onMap, instances).filter((entry) =>
				matches(entry.name),
			),
		// biome-ignore lint/correctness/useExhaustiveDependencies: matches 随 keyword 变化
		[characters, onMap, instances, keyword],
	);
	const { moduleList, libraryList } = useMemo(() => {
		const entries = (library ?? [])
			.filter(
				(character) =>
					character.kind === "npc" &&
					(ruleId === null || character.ruleId === ruleId) &&
					matches(character.name),
			)
			.map<PlacementEntry & { id: string }>((character) => ({
				id: character.id,
				key: `library:${character.id}`,
				name: character.name,
				image: null,
				badge: t("map.place.instance"),
				// 模组模板里的 token 直接引用资料库 NPC，可以标出「已在地图上」；团内的 token 指向独立实例
				onMap: isModule && onMap.has(character.id),
				source: {
					kind: "spawn" as const,
					characterId: character.id,
					name: character.name,
					prototype: parsePrototypeToken(character.prototypeTokenJson),
				},
			}));
		return {
			moduleList: entries.filter((entry) => moduleNpcIds.has(entry.id)),
			libraryList: entries.filter((entry) => !moduleNpcIds.has(entry.id)),
		};
		// biome-ignore lint/correctness/useExhaustiveDependencies: matches 随 keyword 变化
	}, [library, ruleId, keyword, moduleNpcIds, onMap, isModule]);

	async function place(entry: PlacementEntry) {
		if (pending) {
			return;
		}
		setPending(entry.key);
		try {
			await placeToken(session, entry.source);
			toast.success(t("map.place.placed", { name: entry.name }));
		} catch (error) {
			toast.error(errorText(error, "map.place.failed"));
		} finally {
			setPending(null);
		}
	}

	return (
		<div className={cn("flex min-h-0 flex-col gap-3", className)}>
			<p className="text-md-on-surface-variant text-label-medium">
				{t(isModule ? "map.place.descriptionModule" : "map.place.description")}
			</p>
			<InputGroup className="h-10">
				<InputGroupAddon>
					<Search />
				</InputGroupAddon>
				<InputGroupInput
					value={query}
					aria-label={t("map.place.search")}
					placeholder={t("map.place.search")}
					onChange={(event) => setQuery(event.target.value)}
				/>
			</InputGroup>
			<div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pr-1">
				{sessionCharacters ? (
					<PlacementGroup
						title={t("map.place.sessionCharacters")}
						entries={sessionList}
						pending={pending}
						onPlace={place}
					/>
				) : null}
				{moduleId ? (
					<PlacementGroup
						title={t("map.place.moduleNpcs")}
						entries={moduleList}
						pending={pending}
						onPlace={place}
						loading={library === null}
					/>
				) : null}
				<PlacementGroup
					title={t("map.place.libraryNpcs")}
					entries={libraryList}
					pending={pending}
					onPlace={place}
					loading={library === null}
				/>
			</div>
		</div>
	);
}

function PlacementGroup({
	title,
	entries,
	pending,
	loading,
	onPlace,
}: {
	title: string;
	entries: readonly PlacementEntry[];
	pending: string | null;
	loading?: boolean;
	onPlace: (entry: PlacementEntry) => void;
}) {
	return (
		<section className="flex flex-col gap-1.5">
			<h3 className="text-md-on-surface-variant text-label-medium-emph">{title}</h3>
			{entries.length === 0 && !loading ? (
				<EmptyState
					icon={UserPlus}
					title={t("map.place.empty")}
					className="bg-transparent py-4"
				/>
			) : (
				entries.map((entry) => (
					<div
						key={entry.key}
						draggable
						onDragStart={(event) => {
							event.dataTransfer.setData(
								TOKEN_SOURCE_MIME,
								encodeTokenSource(entry.source),
							);
							event.dataTransfer.effectAllowed = "copy";
						}}
						className="bg-md-surface-container-high flex items-center gap-3 rounded-xl px-3 py-2"
					>
						<span className="bg-md-surface-container-highest text-md-on-surface-variant relative grid size-9 shrink-0 place-items-center overflow-hidden rounded-full text-label-medium-emph">
							{entry.image ? (
								<img
									src={entry.image}
									alt=""
									draggable={false}
									className="size-full object-cover"
								/>
							) : (
								entry.name.slice(0, 1)
							)}
						</span>
						<span className="flex min-w-0 flex-1 flex-col">
							<span className="truncate text-body-medium">{entry.name}</span>
							<span className="flex items-center gap-1">
								<Badge variant="soft" size="sm">
									{entry.badge}
								</Badge>
								{entry.onMap ? (
									<Badge variant="soft" tone="success" size="sm">
										{t("map.place.onMap")}
									</Badge>
								) : null}
							</span>
						</span>
						<Button
							type="button"
							size="xs"
							variant="tonal"
							disabled={pending !== null}
							aria-label={`${t("map.place.action")} ${entry.name}`}
							onClick={() => onPlace(entry)}
						>
							<Plus />
							{t("map.place.action")}
						</Button>
					</div>
				))
			)}
		</section>
	);
}
