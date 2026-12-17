import type { dnd5e, dnd5r, TokenOcclusionResult } from "@cogm/shared";
import type { MapTargetSpatialRelation } from "./rule-system";
import { mapDistance } from "@cogm/shared";

type Cover = dnd5e.Cover | dnd5r.Cover;
const COVER_RANK: Record<Cover, number> = {
	none: 0,
	half: 1,
	"three-quarters": 2,
	total: 3,
};

/**
 * 将地图阻挡墙遮挡结果映射为 D&D 掩护等级：
 * 仅当来源与目标间所有采样射线均被阻挡（fullyBlocked）时判为全掩护（total）。
 */
export function coverFromOcclusion(
	occlusion: TokenOcclusionResult,
): Cover {
	if (occlusion.fullyBlocked) return "total";
	if (occlusion.blockedCorners >= 3) return "three-quarters";
	if (occlusion.blockedCorners >= 1 || occlusion.centerBlocked) return "half";
	return "none";
}

export function maxCover(
	left: Cover | undefined,
	right: Cover | undefined,
): Cover | undefined {
	if (!left) return right;
	if (!right) return left;
	return COVER_RANK[left] >= COVER_RANK[right] ? left : right;
}

/** 服务端地图测距优先于客户端手填；无法测距或单位未知时回退客户端手填。 */
export function resolveRelationDistanceFeet(
	relation: MapTargetSpatialRelation | undefined,
	fallback: number | undefined,
): number | undefined {
	return mapDistance(relation, "ft") ?? fallback;
}

/** 服务端阻挡墙掩护作为权威下限，客户端手填不得弱化墙体掩护，但允许更高手动掩护（如生物/矮桌）。 */
export function resolveRelationCover(
	relation: MapTargetSpatialRelation | undefined,
	manual: Cover | undefined,
): Cover | undefined {
	if (!relation) return manual;
	return maxCover(coverFromOcclusion(relation.occlusion), manual);
}
