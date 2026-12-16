import type { CharacterDto, MapPoint, SnapshotCharacter } from "@cogm/shared";
import { GripVertical, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { t, useI18nVersion } from "@/i18n";
import { fetchAllPages, mediaVariantUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { useExternalList } from "../host/use-external-list";
import { type MapSession, useTokenDocsVersion } from "../map-session";
import { parsePrototypeToken, type PlacementSource } from "../tokens/placement";
import { linkedSource, PlacementSyncError, placeToken } from "../tokens/placement-actions";
import { beginTokenDrag, endTokenDrag } from "./token-drag";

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
				image: source.kind === "linked" && source.img ? mediaVariantUrl(source.img, "thumb") : null,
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
 * 模组编辑器没有团内人物、并把本模组关联的 NPC 置顶）。
 */
export function TokenPlacementPanel({
	session,
	onPlaced,
	className,
}: {
	session: MapSession;
	onPlaced?: () => void;
	className?: string;
}) {
	useI18nVersion();
	const { sessionCharacters, moduleId } = session.host.tokens;
	const characters = useExternalList(sessionCharacters);
	const ruleId = session.host.getRuleId();
	const isModule = session.host.kind === "module";
	const [library, setLibrary] = useState<CharacterDto[] | null>(null);
	const [moduleNpcIds, setModuleNpcIds] = useState<ReadonlySet<string>>(() => new Set());
	const [query, setQuery] = useState("");
	const [pending, setPending] = useState<string | null>(null);
	const docsVersion = useTokenDocsVersion(session);
	const touch = useMediaQuery("(pointer: coarse)");
	const request = useRef<AbortController | null>(null);

	useEffect(() => {
		return () => {
			endTokenDrag(session);
			request.current?.abort();
		};
	}, [session]);

	useEffect(() => {
		let cancelled = false;
		const linked = moduleId
			? fetchAllPages<CharacterDto>(`/gm/modules/${encodeURIComponent(moduleId)}/characters`)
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
	const matches = useCallback((name: string) => name.toLowerCase().includes(keyword), [keyword]);

	const sessionList = useMemo(
		() => sessionEntries(characters, onMap, instances).filter((entry) => matches(entry.name)),
		[characters, onMap, instances, matches],
	);
	const { moduleList, libraryList } = useMemo(() => {
		const entries = (library ?? [])
			.filter(
				(character) =>
					character.kind === "npc" &&
					character.originType !== "token-instance" &&
					(ruleId === null || character.ruleId === ruleId) &&
					matches(character.name),
			)
			.map<PlacementEntry & { id: string }>((character) => {
				const prototype = parsePrototypeToken(character.prototypeTokenJson);
				return {
					id: character.id,
					key: `library:${character.id}`,
					name: character.name,
					image: prototype?.img ? mediaVariantUrl(prototype.img, "thumb") : null,
					badge: t("map.place.instance"),
					// 模组模板里的 token 直接引用资料库 NPC，可以标出「已在地图上」；团内的 token 指向独立实例
					onMap: isModule && onMap.has(character.id),
					source: {
						kind: "spawn" as const,
						characterId: character.id,
						name: character.name,
						prototype,
					},
				};
			});
		return {
			moduleList: entries.filter((entry) => moduleNpcIds.has(entry.id)),
			libraryList: entries.filter((entry) => !moduleNpcIds.has(entry.id)),
		};
	}, [library, ruleId, matches, moduleNpcIds, onMap, isModule]);

	async function place(entry: PlacementEntry, point?: MapPoint, snap = true) {
		if (request.current) return;
		const controller = new AbortController();
		request.current = controller;
		setPending(entry.key);
		try {
			const ids = await placeToken(session, entry.source, { point, snap, signal: controller.signal });
			if (controller.signal.aborted || !ids.length) return;
			toast.success(t("map.place.placed", { name: entry.name }));
			onPlaced?.();
			session.engine.canvas.focus({ preventScroll: true });
		} catch (error) {
			if (!controller.signal.aborted) {
				toast.error(
					error instanceof PlacementSyncError
						? t("map.place.syncUnconfirmed")
						: errorText(error, "map.place.failed"),
				);
			}
		} finally {
			request.current = null;
			if (!controller.signal.aborted) setPending(null);
		}
	}

	const groups = [
		{ title: t("map.place.sessionCharacters"), entries: sessionList },
		{ title: t("map.place.moduleNpcs"), entries: moduleList },
		{ title: t("map.place.libraryNpcs"), entries: libraryList },
	].filter(({ entries }) => entries.length > 0);
	return (
		<div className={cn("flex min-w-0 flex-col gap-2", className)}>
			<InputGroup className="h-11 shrink-0">
				<InputGroupAddon>
					<Search />
				</InputGroupAddon>
				<InputGroupInput
					type="search"
					value={query}
					aria-label={t("map.place.search")}
					placeholder={t("map.place.search")}
					onInput={(event) => setQuery(event.currentTarget.value)}
				/>
			</InputGroup>
			<p className="text-foreground-muted text-body-small">
				{t(touch ? "map.place.touch" : "map.place.description")}
				{isModule && t("map.place.descriptionModule")}
			</p>
			<div className="flex min-h-20 flex-col gap-3 overflow-y-auto overscroll-contain px-1 pb-1">
				{groups.map(({ title, entries }) => (
					<section key={title} className="flex min-w-0 flex-col gap-1">
						<h3 className="text-foreground-muted text-label-medium-emph">{title}</h3>
						{entries.map((entry) => (
							<Button
								key={entry.key}
								type="button"
								size="sm"
								shape="square"
								variant="tertiary"
								className="h-auto min-h-14 w-full min-w-0 cursor-grab justify-start gap-2 bg-field px-2 py-2 text-left active:cursor-grabbing focus-visible:ring-inset focus-visible:ring-offset-0"
								disabled={pending !== null}
								draggable={pending === null}
								aria-label={`${t("map.place.action")} ${entry.name}`}
								aria-description={entry.onMap ? `${entry.badge}，${t("map.place.onMap")}` : entry.badge}
								onClick={() => void place(entry)}
								onDragStart={(event) => {
									beginTokenDrag(
										session,
										event.dataTransfer,
										(point, snap) => void place(entry, point, snap),
									);
								}}
								onDragEnd={() => endTokenDrag(session)}
							>
								<span title={t("map.place.drag")} className="text-foreground-muted">
									<GripVertical aria-hidden />
								</span>
								<Avatar
									shape={entry.source.kind === "linked" ? "circle" : "square"}
									className="bg-md-tertiary-container"
								>
									{entry.image && <AvatarImage src={entry.image} alt="" draggable={false} />}
									<AvatarFallback className="text-md-on-tertiary-container text-title-medium-emph">
										{Array.from(entry.name)[0]}
									</AvatarFallback>
								</Avatar>
								<span className="flex min-w-0 flex-1 flex-col gap-0.5">
									<span className="truncate text-label-large-emph" title={entry.name}>
										{entry.name}
									</span>
									<span className="flex flex-wrap items-center gap-1 text-foreground-muted text-label-small">
										{entry.badge}
										{entry.onMap && (
											<Badge variant="soft" tone="success" size="sm">
												{t("map.place.onMap")}
											</Badge>
										)}
									</span>
								</span>
								<span className="flex items-center gap-0.5 text-accent text-label-medium-emph">
									<Plus />
									{t(pending === entry.key ? "map.place.placing" : "map.place.action")}
								</span>
							</Button>
						))}
					</section>
				))}
				{library === null || groups.length === 0 ? (
					<p role="status" className="text-foreground-muted text-body-small">
						{t(library === null ? "map.place.loading" : keyword ? "map.place.noMatch" : "map.place.empty")}
					</p>
				) : null}
			</div>
		</div>
	);
}
