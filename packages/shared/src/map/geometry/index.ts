export {
	dedupeMapPoints,
	firstBlockedMovement,
	testMovement,
	testMovementPath,
	type MovementHit,
	type MovementPathSegment,
	type WallSource,
} from "./movement";
export { regionContainsPoint, segmentRegionTransitions, type RegionTransition } from "./region";
export { visibilityPolygon, wallThresholdToPixels, type VisibilityOptions, type WallSense } from "./visibility";
export { WallQuadtree, type WallBounds } from "./wall-index";
export { tokenCenter } from "./token";
export {
	measureTokenDistance,
	measureTokenToPointDistance,
	testPointToTokenOcclusion,
	testTokenOcclusion,
	testTokenToPointOcclusion,
	type TokenFootprint,
	type TokenOcclusionResult,
} from "./spatial";
