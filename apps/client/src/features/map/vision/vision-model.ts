import {
	BASIC_SENSES, BASIC_VISION, distanceToPixels,
	mapCanvasRect,
	tokenCenter,
	visibilityPolygon,
	WallQuadtree,
	wallThresholdToPixels,
	type MapConfig,
	type MapPoint,
	type SceneDoc, type RuleSenses, type SenseDefinition,
} from "@cogm/shared";
import { pointInPolygon } from "../geometry";
import { illuminated, type LightField } from "../lighting/light-model";

type Token = SceneDoc<"tokens">;
type Wall = SceneDoc<"walls">;

export interface VisionSource {
	origin: MapPoint;
	points: MapPoint[];
	flat: number[];
	litOnly: boolean;
	mode?: SenseDefinition;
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

export class TokenVisionCache {
	private walls: readonly Wall[] | null = null;
	private config: MapConfig | null = null;
	private index = new WallQuadtree<Wall>([]);
	private senses: RuleSenses = BASIC_SENSES;
	private readonly detection = new Map<string, CachedVision>();
	private readonly polygons = new Map<string, CachedVision>();

	configure(config: MapConfig, walls: readonly Wall[], senses: RuleSenses = BASIC_SENSES): void {
		if (this.config === config && this.walls === walls && this.senses === senses) return;
		this.senses = senses;
		this.config = config;
		this.detection.clear();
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
		const { sight } = token;
		const mode = sight.range === 0 ? BASIC_VISION : this.senses.vision.find(({ id }) => id === sight.visionMode) ?? BASIC_VISION;
		if (!config || !sight?.enabled) return null;
		const origin = tokenCenter(token, config.grid.size);
		const key = [origin.x, origin.y, token.rotation, sight.range, sight.angle, mode.id].join(",");
		const previous = this.polygons.get(token.id);
		if (previous?.key === key) return previous.source;
		const bounds = mapCanvasRect(config);
		const radius = sight.range > 0 ? distanceToPixels(config.grid, sight.range) : Math.hypot(
			Math.max(Math.abs(origin.x - bounds.x), Math.abs(origin.x - bounds.x - bounds.width)),
			Math.max(Math.abs(origin.y - bounds.y), Math.abs(origin.y - bounds.y - bounds.height)),
		);
		const points = visibilityPolygon(origin, mode.wallSense ? this.index : [], mode.wallSense ?? "sight", {
			radius,
			angle: sight.angle,
			rotation: token.rotation,
		});
		const source = { origin, points, flat: points.flatMap(({ x, y }) => [x, y]), litOnly: mode.light === "basic" && sight.range === 0, mode };
		this.polygons.set(token.id, { key, source });
		return source;
	}
	detects(observer: Token, target: Token, field: LightField, invisible = this.isInvisible(target)): SenseDefinition | undefined {
		const config = this.config;
		if (!config || observer.id === target.id) return;
		const origin = tokenCenter(observer, config.grid.size);
		const point = tokenCenter(target, config.grid.size);
		for (const active of observer.detectionModes ?? []) {
			const mode = this.senses.detection.find(({ id }) => id === active.id);
			if (!mode || !active.enabled || active.range <= 0 ||
				(mode.groundContact && (observer.elevation !== 0 || target.elevation !== 0)) ||
				(invisible && !mode.seesInvisible) || (mode.light === "basic" && !illuminated(field, point))) continue;
			const radius = distanceToPixels(config.grid, active.range);
			if (Math.hypot(point.x - origin.x, point.y - origin.y) > radius) continue;
			if (!mode.wallSense) return mode;
			const id = JSON.stringify([observer.id, mode.id]);
			const key = JSON.stringify([origin.x, origin.y, radius]);
			let cached = this.detection.get(id);
			if (cached?.key !== key) {
				const points = visibilityPolygon(origin, this.index, mode.wallSense, { radius });
				cached = { key, source: { origin, flat: points.flatMap(({ x, y }) => [x, y]), points, litOnly: false } };
				this.detection.set(id, cached);
			}
			if (visionContains([cached.source], point)) return mode;
		}
	}

	isInvisible(token: Token, active: readonly string[] = []): boolean {
		return this.senses.invisibleStatuses?.some((status) => token.statusIds.includes(status) || active.includes(status)) ?? false;
	}

}

export function visionContains(sources: readonly VisionSource[], point: MapPoint, field?: LightField): boolean {
	return sources.some(({ origin, flat, litOnly, mode }) =>
		(!(mode?.blocksMagicalDarkness && field?.negative.some((source) => pointInPolygon(point, source.flat)))) &&
		(!litOnly || (field !== undefined && illuminated(field, point))) &&
		((origin.x === point.x && origin.y === point.y) || pointInPolygon(point, flat)));
}
