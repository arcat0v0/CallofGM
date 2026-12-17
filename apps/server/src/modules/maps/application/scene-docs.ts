import type { MapPoint, SceneDocCollection } from "@cogm/shared";
import type { ProducedEvent, VisibilityScope } from "@/modules/realtime";
import {
	audienceScope,
	type DocAudience,
	docAudience,
	groupByAudience,
	type HandoutAudiences,
	NO_HANDOUT_AUDIENCES,
	sameAudience,
} from "./note-audience";
import type { StoredSceneDoc } from "./ports";

type WireSceneDoc = Record<string, unknown> &
	Pick<StoredSceneDoc, "id" | "sort" | "hidden" | "createdBy">;

/** 传输用文档：信封字段与数据字段平铺 */
export function toWireDoc(doc: StoredSceneDoc): WireSceneDoc {
	return {
		...doc.data,
		id: doc.id,
		sort: doc.sort,
		hidden: doc.hidden,
		createdBy: doc.createdBy,
	};
}

function isSecretDoor(collection: SceneDocCollection, doc: StoredSceneDoc): boolean {
	return collection === "walls" && doc.data.door === "secret";
}

/** 秘密门给玩家投影为普通墙。开门时保留透明墙段，以免改变碰撞与感官计算。 */
export function toPlayerWireDoc(
	collection: SceneDocCollection,
	doc: StoredSceneDoc,
): WireSceneDoc {
	const wire = toWireDoc(doc);
	if (!isSecretDoor(collection, doc)) return wire;
	const open = wire.ds === "open";
	return {
		...wire,
		door: "none",
		ds: "closed",
		...(open
			? { move: "none", sight: "none", light: "none", sound: "none", threshold: 0 }
			: {}),
	};
}

export interface DocChange {
	before: StoredSceneDoc;
	after: StoredSceneDoc;
	/** 本次更新中由服务端校验过的棋子中心移动折线（仅内存用于区域触发，不持久化、不下发） */
	movePath?: readonly MapPoint[];
}

/**
 * 按可见性拆分事件：hidden 文档只发 GM（服务端过滤，玩家端拿不到）；
 * 显隐切换对玩家表现为 created / deleted，对 GM 表现为 updated。
 * 地图笔记另按关联情报的发放范围缩小受众（见 `note-audience.ts`）。
 */
export function buildCreatedEvents(
	sceneId: string,
	collection: SceneDocCollection,
	docs: StoredSceneDoc[],
	audiences: HandoutAudiences = NO_HANDOUT_AUDIENCES,
): ProducedEvent[] {
	const events: ProducedEvent[] = [];
	const emit = (group: WireSceneDoc[], visibility: VisibilityScope) => {
		if (group.length === 0) return;
		events.push({
			type: "scene-doc:created",
			payload: { sceneId, collection, docs: group },
			visibility,
		});
	};
	for (const { audience, docs: group } of groupByAudience(collection, docs, audiences)) {
		if (audience.kind !== "public" || collection !== "walls") {
			emit(group.map(toWireDoc), audienceScope(audience));
			continue;
		}
		const normal: WireSceneDoc[] = [];
		const secret: WireSceneDoc[] = [];
		const projected: WireSceneDoc[] = [];
		for (const doc of group) {
			if (isSecretDoor(collection, doc)) {
				secret.push(toWireDoc(doc));
				projected.push(toPlayerWireDoc(collection, doc));
			} else {
				normal.push(toWireDoc(doc));
			}
		}
		emit(normal, { type: "public" });
		emit(secret, { type: "gmOnly" });
		emit(projected, { type: "playerOnly" });
	}
	return events;
}

/** 受众变化时，需要从旧受众里「撤走」文档的那部分人（新受众里的人会收到 created） */
function lostAudience(
	before: DocAudience,
	after: DocAudience,
): VisibilityScope | null {
	if (before.kind === "gm") {
		return null;
	}
	if (before.kind === "public") {
		// 无法表达「除某些人以外的所有人」：先对全体玩家撤回，再由 created 补给新受众
		return { type: "playerOnly" };
	}
	if (after.kind === "public") {
		return null;
	}
	const keep = new Set(after.kind === "pcs" ? after.characterIds : []);
	const gone = before.characterIds.filter((id) => !keep.has(id));
	return gone.length > 0 ? { type: "selectedPcIds", pcIds: gone } : null;
}

interface DocBucket {
	scope: VisibilityScope;
	docs: Record<string, unknown>[];
}

interface IdBucket {
	scope: VisibilityScope;
	ids: string[];
}

function bucketFor<T extends { scope: VisibilityScope }>(
	map: Map<string, T>,
	scope: VisibilityScope,
	make: () => T,
): T {
	const key = JSON.stringify(scope);
	let bucket = map.get(key);
	if (!bucket) {
		bucket = make();
		map.set(key, bucket);
	}
	return bucket;
}

export function buildUpdatedEvents(
	sceneId: string,
	collection: SceneDocCollection,
	changes: DocChange[],
	audiences: HandoutAudiences = NO_HANDOUT_AUDIENCES,
): ProducedEvent[] {
	const updated = new Map<string, DocBucket>();
	const created = new Map<string, DocBucket>();
	const deleted = new Map<string, IdBucket>();
	const gmDocs: Record<string, unknown>[] = [];

	for (const { before, after } of changes) {
		const wire = toWireDoc(after);
		const was = docAudience(collection, before, audiences);
		const now = docAudience(collection, after, audiences);
		if (sameAudience(was, now)) {
			if (now.kind === "public" && isSecretDoor(collection, after)) {
				gmDocs.push(wire);
				const scope: VisibilityScope = { type: "playerOnly" };
				const projected = toPlayerWireDoc(collection, after);
				const previous = toPlayerWireDoc(collection, before);
				if (JSON.stringify(projected) !== JSON.stringify(previous)) {
					bucketFor(updated, scope, () => ({ scope, docs: [] })).docs.push(projected);
				}
				continue;
			}
			const scope = audienceScope(now);
			bucketFor(updated, scope, () => ({ scope, docs: [] })).docs.push(wire);
			continue;
		}
		// 受众变化：撤走的人收 deleted，新增（含原有）的人收 created，GM 收 updated
		gmDocs.push(wire);
		const lost = lostAudience(was, now);
		if (lost) {
			bucketFor(deleted, lost, () => ({ scope: lost, ids: [] })).ids.push(
				after.id,
			);
		}
		if (now.kind !== "gm") {
			// GM 已经靠 updated 同步；公开受众只需补给玩家
			const scope: VisibilityScope =
				now.kind === "public" ? { type: "playerOnly" } : audienceScope(now);
			bucketFor(created, scope, () => ({ scope, docs: [] })).docs.push(
				toPlayerWireDoc(collection, after),
			);
		}
	}

	const events: ProducedEvent[] = [];
	for (const bucket of updated.values()) {
		events.push({
			type: "scene-doc:updated",
			payload: { sceneId, collection, docs: bucket.docs },
			visibility: bucket.scope,
		});
	}
	// deleted 的 selectedPcIds 范围 GM 也会收到：排在 GM 自己的 updated 之前，由后者纠正
	for (const bucket of deleted.values()) {
		events.push({
			type: "scene-doc:deleted",
			payload: { sceneId, collection, ids: bucket.ids },
			visibility: bucket.scope,
		});
	}
	for (const bucket of created.values()) {
		events.push({
			type: "scene-doc:created",
			payload: { sceneId, collection, docs: bucket.docs },
			visibility: bucket.scope,
		});
	}
	if (gmDocs.length > 0) {
		events.push({
			type: "scene-doc:updated",
			payload: { sceneId, collection, docs: gmDocs },
			visibility: { type: "gmOnly" },
		});
	}
	return events;
}

export function buildDeletedEvents(
	sceneId: string,
	collection: SceneDocCollection,
	removed: StoredSceneDoc[],
): ProducedEvent[] {
	const events: ProducedEvent[] = [];
	const visible = removed.filter((doc) => !doc.hidden).map((doc) => doc.id);
	const hidden = removed.filter((doc) => doc.hidden).map((doc) => doc.id);
	if (visible.length > 0) {
		events.push({
			type: "scene-doc:deleted",
			payload: { sceneId, collection, ids: visible },
			visibility: { type: "public" },
		});
	}
	if (hidden.length > 0) {
		events.push({
			type: "scene-doc:deleted",
			payload: { sceneId, collection, ids: hidden },
			visibility: { type: "gmOnly" },
		});
	}
	return events;
}

/**
 * 新场景快照：GM 全量，玩家快照只含「人人可见」的文档。
 * 受众受限的笔记（关联了情报）不进共享的玩家快照，随后按受众单独补发 created。
 */
export function buildSnapshotEvents(
	sceneId: string,
	all: Record<SceneDocCollection, StoredSceneDoc[]>,
	audiences: HandoutAudiences = NO_HANDOUT_AUDIENCES,
): ProducedEvent[] {
	const gm: Record<string, unknown[]> = {};
	const player: Record<string, unknown[]> = {};
	const restricted: ProducedEvent[] = [];
	for (const [collection, docs] of Object.entries(all) as Array<
		[SceneDocCollection, StoredSceneDoc[]]
	>) {
		gm[collection] = docs.map(toWireDoc);
		const shared: StoredSceneDoc[] = [];
		for (const { audience, docs: group } of groupByAudience(
			collection,
			docs,
			audiences,
		)) {
			if (audience.kind === "public") {
				shared.push(...group);
			} else if (audience.kind === "pcs") {
				restricted.push({
					type: "scene-doc:created",
					payload: { sceneId, collection, docs: group.map(toWireDoc) },
					visibility: audienceScope(audience),
				});
			}
		}
		// 分组会打乱顺序：还原为与 GM 快照一致的 sort 顺序
		const order = new Map(docs.map((doc, index) => [doc.id, index]));
		shared.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
		player[collection] = shared.map((doc) => toPlayerWireDoc(collection, doc));
	}
	return [
		{
			type: "scene-doc:snapshot",
			payload: { sceneId, docs: gm },
			visibility: { type: "gmOnly" },
		},
		{
			type: "scene-doc:snapshot",
			payload: { sceneId, docs: player },
			visibility: { type: "playerOnly" },
		},
		...restricted,
	];
}

/**
 * 情报被发放（公开，或为秘密发放追加接收人）后，当前场景里关联该情报的笔记
 * 要对新增的受众出现。`created` 是 upsert 语义，已经看得到的人收到重复事件也无副作用。
 */
export function buildNoteRevealEvents(
	sceneId: string,
	notes: readonly StoredSceneDoc[],
	handoutId: string,
	scope: VisibilityScope,
): ProducedEvent[] {
	const linked = notes.filter(
		(note) => !note.hidden && note.data.handoutId === handoutId,
	);
	if (linked.length === 0) {
		return [];
	}
	return [
		{
			type: "scene-doc:created",
			payload: { sceneId, collection: "notes", docs: linked.map(toWireDoc) },
			visibility: scope,
		},
	];
}
