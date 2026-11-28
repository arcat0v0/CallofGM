import {
	distanceToPixels,
	mapCanvasRect,
	tokenCenter,
	visibilityPolygon,
	WallQuadtree,
	wallThresholdToPixels,
	type MapConfig,
	type MapPoint,
	type SceneDoc,
} from "@cogm/shared";
import { pointInPolygon } from "../geometry";

type Token = SceneDoc<"tokens">;
type Wall = SceneDoc<"walls">;

export interface VisionSource {
	origin: MapPoint;
	points: MapPoint[];
	flat: number[];
}

interface CachedVision {
	key: string;
	source: VisionSource;
}

export function visionPerspective(
	tokens: readonly Token[],
	selection: readonly string[],
	owns: (token: Token) => boolean,
	isGm: boolean,
	viewAs: string | null,
): readonly Token[] | null {
	if (isGm) {
		const token = tokens.find((doc) => doc.id === viewAs);
		return token ? [token] : null;
	}
	const owned = tokens.filter(owns);
	const selected = selection.map((id) => owned.find((token) => token.id === id)).find(Boolean);
	return selected ? [selected] : owned;
}

/** Task 7 supplies local illumination here, alongside the scene-wide fallback. */
export function isSceneLit(config: MapConfig): boolean {
	return config.darkness === 0 ||
		(config.globalLight.enabled && config.darkness < config.globalLight.threshold);
}

/** Rule vision modes will adapt this basic source profile before the wall sweep. */
function basicVision(token: Token) {
	return token.sight;
}

export class TokenVisionCache {
	private walls: readonly Wall[] | null = null;
	private config: MapConfig | null = null;
	private index = new WallQuadtree<Wall>([]);
	private readonly polygons = new Map<string, CachedVision>();

	configure(config: MapConfig, walls: readonly Wall[]): void {
		if (this.config === config && this.walls === walls) return;
		this.config = config;
		this.walls = walls;
		this.index = new WallQuadtree(walls.map((wall) => wallThresholdToPixels(wall, config.grid)));
		this.polygons.clear();
	}

	prune(tokens: readonly Token[]): void {
		const ids = new Set(tokens.map(({ id }) => id));
		for (const id of this.polygons.keys()) {
			if (!ids.has(id)) this.polygons.delete(id);
		}
	}

	get(token: Token): VisionSource | null {
		const config = this.config;
		const sight = basicVision(token);
		if (!config || !sight?.enabled || (sight.range <= 0 && !isSceneLit(config))) return null;
		const origin = tokenCenter(token, config.grid.size);
		const key = [origin.x, origin.y, token.rotation, sight.range, sight.angle].join(",");
		const previous = this.polygons.get(token.id);
		if (previous?.key === key) return previous.source;
		const bounds = mapCanvasRect(config);
		const radius = sight.range > 0 ? distanceToPixels(config.grid, sight.range) : Math.hypot(
			Math.max(Math.abs(origin.x - bounds.x), Math.abs(origin.x - bounds.x - bounds.width)),
			Math.max(Math.abs(origin.y - bounds.y), Math.abs(origin.y - bounds.y - bounds.height)),
		);
		const points = visibilityPolygon(origin, this.index, "sight", {
			radius,
			angle: sight.angle,
			rotation: token.rotation,
		});
		const source = { origin, points, flat: points.flatMap(({ x, y }) => [x, y]) };
		this.polygons.set(token.id, { key, source });
		return source;
	}
}

export function visionContains(sources: readonly VisionSource[], point: MapPoint): boolean {
	return sources.some(({ origin, flat }) =>
		(origin.x === point.x && origin.y === point.y) || pointInPolygon(point, flat));
}
