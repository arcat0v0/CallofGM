import type { SceneDocCollection } from "@cogm/shared";
import type { VisibilityScope } from "@/modules/realtime";
import type { StoredSceneDoc } from "./ports";

/**
 * 地图笔记的受众：关联情报（`handoutId`）的笔记只让「已获授该情报」的玩家看到。
 * 与 `handout:granted` 的投递规则完全同源——公开发放对所有人，秘密发放只对接收人物的认领者。
 */
export interface HandoutAudience {
	/** 存在公开发放 */
	isPublic: boolean;
	/** 秘密发放的接收人物 id（所有未公开的发放合并） */
	characterIds: ReadonlySet<string>;
}

/** 按情报 id 索引；没有发放记录的情报不在表里 */
export type HandoutAudiences = ReadonlyMap<string, HandoutAudience>;

export const NO_HANDOUT_AUDIENCES: HandoutAudiences = new Map();

/** 文档的可见范围：GM 独享 / 所有人 / 指定 PC 人物的认领者（GM 恒可见） */
export type DocAudience =
	| { kind: "gm" }
	| { kind: "public" }
	| { kind: "pcs"; characterIds: readonly string[] };

export function docAudience(
	collection: SceneDocCollection,
	doc: Pick<StoredSceneDoc, "hidden" | "data">,
	audiences: HandoutAudiences,
): DocAudience {
	if (doc.hidden) {
		return { kind: "gm" };
	}
	if (collection !== "notes") {
		return { kind: "public" };
	}
	const handoutId = doc.data.handoutId;
	if (typeof handoutId !== "string" || handoutId === "") {
		return { kind: "public" };
	}
	const audience = audiences.get(handoutId);
	if (!audience) {
		return { kind: "gm" };
	}
	if (audience.isPublic) {
		return { kind: "public" };
	}
	return audience.characterIds.size > 0
		? { kind: "pcs", characterIds: [...audience.characterIds].sort() }
		: { kind: "gm" };
}

export function sameAudience(a: DocAudience, b: DocAudience): boolean {
	if (a.kind !== b.kind) {
		return false;
	}
	if (a.kind !== "pcs" || b.kind !== "pcs") {
		return true;
	}
	return (
		a.characterIds.length === b.characterIds.length &&
		a.characterIds.every((id, index) => id === b.characterIds[index])
	);
}

export function audienceKey(audience: DocAudience): string {
	return audience.kind === "pcs"
		? `pcs:${audience.characterIds.join(",")}`
		: audience.kind;
}

/** 受众 → 事件可见性（GM 在 public 与 selectedPcIds 下同样会收到） */
export function audienceScope(audience: DocAudience): VisibilityScope {
	switch (audience.kind) {
		case "gm":
			return { type: "gmOnly" };
		case "public":
			return { type: "public" };
		case "pcs":
			return { type: "selectedPcIds", pcIds: [...audience.characterIds] };
	}
}

/** 玩家（含 OB）按其认领的人物是否看得到该受众的文档；GM 恒可见 */
export function viewerCanSee(
	audience: DocAudience,
	viewer: { isGm: boolean; claimedCharacterId: string | null },
): boolean {
	if (viewer.isGm) {
		return true;
	}
	switch (audience.kind) {
		case "gm":
			return false;
		case "public":
			return true;
		case "pcs":
			return (
				viewer.claimedCharacterId !== null &&
				audience.characterIds.includes(viewer.claimedCharacterId)
			);
	}
}

/** 按受众把文档分组，返回稳定顺序 */
export function groupByAudience(
	collection: SceneDocCollection,
	docs: readonly StoredSceneDoc[],
	audiences: HandoutAudiences,
): Array<{ audience: DocAudience; docs: StoredSceneDoc[] }> {
	const groups = new Map<
		string,
		{ audience: DocAudience; docs: StoredSceneDoc[] }
	>();
	for (const doc of docs) {
		const audience = docAudience(collection, doc, audiences);
		const key = audienceKey(audience);
		const group = groups.get(key);
		if (group) {
			group.docs.push(doc);
		} else {
			groups.set(key, { audience, docs: [doc] });
		}
	}
	return [...groups.values()];
}
