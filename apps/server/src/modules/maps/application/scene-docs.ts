import type { SceneDocCollection } from "@cogm/shared";
import type { ProducedEvent } from "@/modules/realtime";
import type { StoredSceneDoc } from "./ports";

/** 传输用文档：信封字段与数据字段平铺 */
export function toWireDoc(doc: StoredSceneDoc): Record<string, unknown> {
	return {
		...doc.data,
		id: doc.id,
		sort: doc.sort,
		hidden: doc.hidden,
		createdBy: doc.createdBy,
	};
}

export interface DocChange {
	before: StoredSceneDoc;
	after: StoredSceneDoc;
}

/**
 * 按可见性拆分事件：hidden 文档只发 GM（服务端过滤，玩家端拿不到）；
 * 显隐切换对玩家表现为 created / deleted，对 GM 表现为 updated。
 */
export function buildCreatedEvents(
	sceneId: string,
	collection: SceneDocCollection,
	docs: StoredSceneDoc[],
): ProducedEvent[] {
	return splitEvents("scene-doc:created", sceneId, collection, {
		publicDocs: docs.filter((doc) => !doc.hidden).map(toWireDoc),
		gmDocs: docs.filter((doc) => doc.hidden).map(toWireDoc),
	});
}

export function buildUpdatedEvents(
	sceneId: string,
	collection: SceneDocCollection,
	changes: DocChange[],
): ProducedEvent[] {
	const events: ProducedEvent[] = [];
	const publicDocs: Record<string, unknown>[] = [];
	const gmDocs: Record<string, unknown>[] = [];
	const revealed: Record<string, unknown>[] = [];
	const concealed: string[] = [];
	for (const { before, after } of changes) {
		const wire = toWireDoc(after);
		if (!before.hidden && !after.hidden) {
			publicDocs.push(wire);
		} else if (before.hidden && after.hidden) {
			gmDocs.push(wire);
		} else if (before.hidden && !after.hidden) {
			gmDocs.push(wire);
			revealed.push(wire);
		} else {
			gmDocs.push(wire);
			concealed.push(after.id);
		}
	}
	events.push(
		...splitEvents("scene-doc:updated", sceneId, collection, {
			publicDocs,
			gmDocs,
		}),
	);
	if (revealed.length > 0) {
		events.push({
			type: "scene-doc:created",
			payload: { sceneId, collection, docs: revealed },
			visibility: { type: "playerOnly" },
		});
	}
	if (concealed.length > 0) {
		events.push({
			type: "scene-doc:deleted",
			payload: { sceneId, collection, ids: concealed },
			visibility: { type: "playerOnly" },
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

function splitEvents(
	type: "scene-doc:created" | "scene-doc:updated",
	sceneId: string,
	collection: SceneDocCollection,
	docs: {
		publicDocs: Record<string, unknown>[];
		gmDocs: Record<string, unknown>[];
	},
): ProducedEvent[] {
	const events: ProducedEvent[] = [];
	if (docs.publicDocs.length > 0) {
		events.push({
			type,
			payload: { sceneId, collection, docs: docs.publicDocs },
			visibility: { type: "public" },
		});
	}
	if (docs.gmDocs.length > 0) {
		events.push({
			type,
			payload: { sceneId, collection, docs: docs.gmDocs },
			visibility: { type: "gmOnly" },
		});
	}
	return events;
}

/** 新场景快照：GM 全量，玩家只含非 hidden 文档 */
export function buildSnapshotEvents(
	sceneId: string,
	all: Record<SceneDocCollection, StoredSceneDoc[]>,
): ProducedEvent[] {
	const gm: Record<string, unknown[]> = {};
	const player: Record<string, unknown[]> = {};
	for (const [collection, docs] of Object.entries(all)) {
		gm[collection] = docs.map(toWireDoc);
		player[collection] = docs.filter((doc) => !doc.hidden).map(toWireDoc);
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
	];
}
