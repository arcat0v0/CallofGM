import type { SceneDocCollection } from "./docs";

/**
 * 场景文档权限矩阵。服务端据此拒绝命令，客户端用同一函数只做工具禁用，避免两套规则漂移。
 * - GM：全部集合全部操作。
 * - 玩家（PC 席位）：移动/旋转自己拥有的 token；创建、修改、删除自己的模板；
 *   在团设置允许时创建、修改、删除自己的绘图；其余集合只读。
 * - OB 与未入座者：只读。
 */
export interface SceneActor {
	isGm: boolean;
	/** 账号 ID；匿名 OB 为 null */
	userId: string | null;
	seatRole: "pc" | "ob" | null;
	/** 玩家认领的 PC 人物 */
	characterId: string | null;
}

export interface SceneDocPolicyContext {
	allowPlayerDrawings: boolean;
}

export interface OwnableDoc {
	createdBy: string | null;
	hidden?: boolean;
}

/** 玩家可以移动/旋转/切换移动方式的 token 字段 */
export const PLAYER_TOKEN_FIELDS = ["x", "y", "rotation", "movementMode"] as const;

export function playerOwnsToken(
	actor: SceneActor,
	token: { characterId?: string | null; ownerUserIds?: readonly string[] },
): boolean {
	if (actor.seatRole !== "pc") {
		return false;
	}
	if (
		actor.userId !== null &&
		(token.ownerUserIds?.includes(actor.userId) ?? false)
	) {
		return true;
	}
	return actor.characterId !== null && token.characterId === actor.characterId;
}

export function canCreateSceneDoc(
	actor: SceneActor,
	collection: SceneDocCollection,
	context: SceneDocPolicyContext,
): boolean {
	if (actor.isGm) {
		return true;
	}
	if (actor.seatRole !== "pc") {
		return false;
	}
	if (collection === "templates") {
		return true;
	}
	return collection === "drawings" && context.allowPlayerDrawings;
}

/** 玩家对既有文档的修改权限；`fields` 为拟修改的字段 */
export function canUpdateSceneDoc(
	actor: SceneActor,
	collection: SceneDocCollection,
	doc: OwnableDoc & {
		data: { characterId?: string | null; ownerUserIds?: readonly string[]; locked?: boolean };
	},
	fields: readonly string[],
	context: SceneDocPolicyContext,
): boolean {
	if (actor.isGm) {
		return true;
	}
	if (actor.seatRole !== "pc" || doc.hidden) {
		return false;
	}
	switch (collection) {
		case "tokens":
			return (
				!doc.data.locked &&
				playerOwnsToken(actor, doc.data) &&
				fields.every((field) =>
					(PLAYER_TOKEN_FIELDS as readonly string[]).includes(field),
				)
			);
		case "templates":
			return actor.userId !== null && doc.createdBy === actor.userId;
		case "drawings":
			return (
				context.allowPlayerDrawings &&
				actor.userId !== null &&
				doc.createdBy === actor.userId
			);
		default:
			return false;
	}
}

export function canDeleteSceneDoc(
	actor: SceneActor,
	collection: SceneDocCollection,
	doc: OwnableDoc,
	context: SceneDocPolicyContext,
): boolean {
	if (actor.isGm) {
		return true;
	}
	if (actor.seatRole !== "pc" || doc.hidden) {
		return false;
	}
	if (collection === "templates") {
		return actor.userId !== null && doc.createdBy === actor.userId;
	}
	return (
		collection === "drawings" &&
		context.allowPlayerDrawings &&
		actor.userId !== null &&
		doc.createdBy === actor.userId
	);
}

/** 玩家不得改动的信封字段（hidden/sort 只有 GM 能改） */
export const GM_ONLY_ENVELOPE_FIELDS = ["hidden", "sort"] as const;
