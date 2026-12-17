import { mapDistance } from "@cogm/shared";
import type { MapTargetSpatialRelation } from "../rule-system";

export function resolveRelationDistanceMeters(relation: MapTargetSpatialRelation | undefined) {
	return mapDistance(relation, "m");
}
