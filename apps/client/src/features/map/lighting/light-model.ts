import {
	distanceToPixels,
	tokenCenter,
	visibilityPolygon,
	wallThresholdToPixels,
	WallQuadtree,
	type MapConfig,
	type MapPoint,
	type SceneDoc,
	type TokenLight,
} from "@cogm/shared";
import { pointInPolygon } from "../geometry";
import type { Rect } from "../engine/view";

export const LIGHT_ANIMATIONS = ["torch", "pulse", "chroma", "wave", "fog", "sunburst", "flame", "ghost"] as const;

export const LIGHT_QUALITY = {
	high: { scale: 1, animation: 2 },
	medium: { scale: 0.5, animation: 1 },
	low: { scale: 0.25, animation: 0 },
} as const;

type Wall = SceneDoc<"walls">;
type Light = SceneDoc<"lights">;
type Token = SceneDoc<"tokens">;

export interface LightSource {
	id: string;
	origin: MapPoint;
	points: MapPoint[];
	flat: number[];
	bounds: Rect;
	radius: number;
	bright: number;
	color: string;
	power: number;
	negative: boolean;
	animation: number;
	speed: number;
	intensity: number;
}

export interface LightField {
	/** 全局光照同时定义基础可见性与较明亮的环境色调。 */
	global: boolean;
	ambient: number;
	positive: readonly LightSource[];
	negative: readonly LightSource[];
}

export function globalIllumination(config: MapConfig): boolean {
	return config.darkness === 0 || (config.globalLight.enabled && config.darkness < config.globalLight.threshold);
}

function covers(source: LightSource, { x, y }: MapPoint): boolean {
	const b = source.bounds;
	return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height &&
		((x === source.origin.x && y === source.origin.y) || pointInPolygon({ x, y }, source.flat));
}

export function illuminated(field: LightField, point: MapPoint): boolean {
	return (field.global || field.positive.some((source) => covers(source, point))) &&
		!field.negative.some((source) => covers(source, point));
}

export function activeLight(light: TokenLight, darkness: number): boolean {
	return light.alpha > 0 && light.luminosity !== 0 && Math.max(light.dim, light.bright) > 0 &&
		darkness >= light.darkness.min && darkness <= light.darkness.max;
}

/** Static radial envelope. A small shoulder connects the bright core and the dim falloff. */
export function lightFalloff(distance: number, bright: number, radius: number): number {
	if (radius <= 0 || distance >= radius) return 0;
	const edge = Math.min(bright / radius, 0.94);
	const d = distance / radius;
	return 0.45 * (1 - smoothstep(edge, 1, d)) +
		(bright > 0 ? 0.55 * (1 - smoothstep(edge * 0.85, edge + 0.06, d)) : 0);
}

function smoothstep(start: number, end: number, value: number): number {
	const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
	return t * t * (3 - 2 * t);
}

export function compositeIllumination(ambient: number, positive: number, darkness: number): number {
	const clamped = (value: number) => Math.max(0, Math.min(1, value));
	return Math.max(0.035, (ambient + (1 - ambient) * clamped(positive)) * (1 - clamped(darkness)));
}

export function boundsOverlap(a: Rect, b: Rect): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width &&
		a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Wall-clipped light polygons are cached independently from animation uniforms. */
export class LightFieldCache {
	private walls: readonly Wall[] | undefined;
	private grid: MapConfig["grid"] | undefined;
	private config: MapConfig | undefined;
	private lights: readonly Light[] | undefined;
	private tokens: readonly Token[] | undefined;
	private index = new WallQuadtree<Wall>([]);
	private entries = new Map<string, { key: string; source: LightSource }>();
	private field!: LightField;

	get(config: MapConfig, walls: readonly Wall[], lights: readonly Light[], tokens: readonly Token[]): LightField {
		if (config === this.config && walls === this.walls && lights === this.lights && tokens === this.tokens) return this.field;
		if (walls !== this.walls || this.grid?.size !== config.grid.size || this.grid.distance !== config.grid.distance) {
			this.index = new WallQuadtree(walls.map((wall) => wallThresholdToPixels(wall, config.grid)));
			this.entries.clear();
		}
		const positive: LightSource[] = [];
		const negative: LightSource[] = [];
		const previous = this.entries;
		const entries = new Map<string, { key: string; source: LightSource }>();
		const add = (id: string, origin: MapPoint, rotation: number, light: TokenLight) => {
			if (!activeLight(light, config.darkness)) return;
			const key = JSON.stringify([origin.x, origin.y, rotation, light]);
			let entry = previous.get(id);
			if (entry?.key !== key) {
				const bright = distanceToPixels(config.grid, light.bright);
				const radius = distanceToPixels(config.grid, Math.max(light.bright, light.dim));
				const points = visibilityPolygon(origin, light.walls ? this.index : [], "light", {
					radius, angle: light.angle, rotation,
				});
				let minX = origin.x, maxX = origin.x, minY = origin.y, maxY = origin.y;
				for (const { x, y } of points) {
					minX = Math.min(minX, x);
					maxX = Math.max(maxX, x);
					minY = Math.min(minY, y);
					maxY = Math.max(maxY, y);
				}
				entry = { key, source: {
					id, origin, points, radius, bright, flat: points.flatMap(({ x, y }) => [x, y]),
					bounds: { x: minX, y: minY, width: maxX - minX, height: maxY - minY },
					color: light.color ?? "#ffffff", power: light.alpha * Math.abs(light.luminosity),
					negative: light.luminosity < 0,
					animation: LIGHT_ANIMATIONS.findIndex((animation) => animation === light.animation.type) + 1,
					intensity: light.animation.intensity / 10,
					speed: light.animation.speed / 5,
				} };
			}
			entries.set(id, entry);
			(entry.source.negative ? negative : positive).push(entry.source);
		};
		for (const light of lights) if (!light.hidden) {
			const { x, y, rotation, id, sort, hidden, createdBy, ...emission } = light;
			add(`light:${id}`, { x, y }, rotation, emission);
		}
		for (const token of tokens) if (!token.hidden && token.light) {
			add(`token:${token.id}`, tokenCenter(token, config.grid.size), token.rotation, token.light);
		}
		const global = globalIllumination(config);
		const ambient = 1 - config.darkness * (global ? 0.22 : 0.88);
		const same = (a: readonly LightSource[], b: readonly LightSource[]) => a.length === b.length && a.every((source, i) => source === b[i]);
		if (!this.field || this.field.global !== global || this.field.ambient !== ambient ||
			!same(positive, this.field.positive) || !same(negative, this.field.negative)) {
			this.field = { global, ambient, positive, negative };
		}
		this.entries = entries;
		this.walls = walls;
		this.grid = config.grid;
		this.config = config;
		this.lights = lights;
		this.tokens = tokens;
		return this.field;
	}
}

export function animationEnabled(tier: keyof typeof LIGHT_QUALITY, tabVisible: boolean, reducedMotion: boolean): boolean {
	return LIGHT_QUALITY[tier].animation > 0 && tabVisible && !reducedMotion;
}

/** One hold per active renderer; release when no animated source contributes to the viewport. */
export class LightAnimationHold {
	private release: (() => void) | undefined;

	constructor(private readonly start: () => () => void) {}

	setActive(active: boolean): void {
		if (active) this.release ??= this.start();
		else {
			this.release?.();
			this.release = undefined;
		}
	}
}
