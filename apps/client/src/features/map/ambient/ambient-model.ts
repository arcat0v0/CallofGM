import {
	distanceToPixels, tokenCenter, visibilityPolygon, WallQuadtree, wallThresholdToPixels,
	type MapConfig, type MapPoint, type SceneDoc,
} from "@cogm/shared";
import { pointInPolygon } from "../geometry";

type Token = SceneDoc<"tokens">;
type Sound = SceneDoc<"ambientSounds">;

export function ambientListeners(
	tokens: readonly Token[], selection: readonly string[], owns: (token: Token) => boolean,
	gm: boolean, center: MapPoint, gridSize: number,
): MapPoint[] {
	const eligible = tokens.filter((token) => gm || owns(token));
	for (const id of selection) {
		const token = eligible.find((candidate) => candidate.id === id);
		if (token) return [tokenCenter(token, gridSize)];
	}
	return gm ? [center] : eligible.map((token) => tokenCenter(token, gridSize));
}

/**
 * 解析当前生效的环境音听者列表：
 * - GM 开启光标试听且指针位于画布内时，临时使用指针位置作为唯一听者；
 * - 否则在允许常规播放时回退到棋子 / 相机听者（模组编辑器无试听时返回空数组保持静音）。
 */
export function resolveAmbientListeners(input: {
	tokens: readonly Token[];
	selection: readonly string[];
	owns: (token: Token) => boolean;
	gm: boolean;
	center: MapPoint;
	gridSize: number;
	auditionPointer?: MapPoint | null;
	allowNormalPlayback?: boolean;
}): MapPoint[] {
	if (input.gm && input.auditionPointer) {
		return [input.auditionPointer];
	}
	if (input.allowNormalPlayback === false) {
		return [];
	}
	return ambientListeners(
		input.tokens,
		input.selection,
		input.owns,
		input.gm,
		input.center,
		input.gridSize,
	);
}

export function ambientAttenuation(distance: number, radius: number, easing: boolean): number {
	if (radius <= 0 || distance >= radius) return 0;
	const remaining = 1 - Math.max(0, distance) / radius;
	return easing ? remaining ** 2 : 1;
}

export function ambientGain(
	sound: Sound, listeners: readonly MapPoint[], radius: number,
	darkness: number, gm: boolean, polygon?: readonly number[],
): number {
	if ((!gm && sound.hidden) || darkness < sound.darkness.min || darkness > sound.darkness.max) return 0;
	let gain = 0;
	for (const listener of listeners) {
		const distance = Math.hypot(listener.x - sound.x, listener.y - sound.y);
		if (polygon && distance > 0 && !pointInPolygon(listener, polygon)) continue;
		gain = Math.max(gain, ambientAttenuation(distance, radius, sound.easing));
	}
	return gain * sound.volume;
}

export class AmbientField {
	private index: WallQuadtree | undefined;
	private walls?: readonly SceneDoc<"walls">[];
	private grid?: MapConfig["grid"];
	private readonly shapes = new Map<string, { key: string; points: readonly number[] }>();

	gains(config: MapConfig, sounds: readonly Sound[], walls: readonly SceneDoc<"walls">[], listeners: readonly MapPoint[], gm: boolean) {
		if (walls !== this.walls || this.grid?.size !== config.grid.size || this.grid.distance !== config.grid.distance) {
			this.walls = walls;
			this.grid = config.grid;
			this.index = new WallQuadtree(walls.map((wall) => wallThresholdToPixels(wall, config.grid)));
			this.shapes.clear();
		}
		const ids = new Set(sounds.map(({ id }) => id));
		for (const id of this.shapes.keys()) if (!ids.has(id)) this.shapes.delete(id);
		return sounds.flatMap((sound) => {
			const radius = distanceToPixels(config.grid, sound.radius);
			if (radius <= 0 || !listeners.some((point) => Math.hypot(point.x - sound.x, point.y - sound.y) < radius)) return [];
			let points: readonly number[] | undefined;
			if (sound.walls) {
				const key = JSON.stringify([sound.x, sound.y, radius]);
				let cached = this.shapes.get(sound.id);
				if (cached?.key !== key) {
					cached = { key, points: visibilityPolygon(sound, this.index!, "sound", { radius }).flatMap(({ x, y }) => [x, y]) };
					this.shapes.set(sound.id, cached);
				}
				points = cached.points;
			}
			const gain = ambientGain(sound, listeners, radius, config.darkness, gm, points);
			return gain > 0 ? [{ id: sound.id, assetId: sound.assetId, gain }] : [];
		});
	}
}
