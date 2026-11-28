import { WallData, type MapPoint, type WallDoc } from "@cogm/shared";

export const WALL_PRESETS = {
	normal: ["普通墙", {}],
	terrain: ["地形墙", { sight: "limited", light: "limited", sound: "limited" }],
	invisible: ["隐形墙", { sight: "none", light: "none", sound: "none" }],
	ethereal: ["虚体墙", { move: "none" }],
	left: ["单向左", { direction: "left" }],
	right: ["单向右", { direction: "right" }],
	door: ["门", { door: "door" }],
	secret: ["密门", { door: "secret" }],
	window: ["窗户", { sight: "proximity", light: "proximity", sound: "proximity", threshold: 5 }],
} as const;

export type WallPreset = keyof typeof WALL_PRESETS;
export const wallPresetKeys = Object.keys(WALL_PRESETS) as WallPreset[];
export type EditMode = "wall" | "light" | "sound";
export const distance = (a: MapPoint, b: MapPoint) => Math.hypot(a.x - b.x, a.y - b.y);
export const wallPoints = ([x, y, endX, endY]: WallData["c"]): [MapPoint, MapPoint] => [
	{ x, y }, { x: endX, y: endY },
];

export function wallSegment(start: MapPoint, end: MapPoint, preset: WallPreset): WallData | null {
	return distance(start, end) < 0.01 ? null : WallData.parse({
		c: [start.x, start.y, end.x, end.y], ...WALL_PRESETS[preset][1],
	});
}

export function wallTypePatches(walls: readonly WallDoc[], preset: WallPreset) {
	return walls.map((wall) => {
		const data = wallSegment(...wallPoints(wall.c), preset);
		return { ...data, id: wall.id, ds: data?.door === wall.door ? wall.ds : "closed" as const };
	});
}

export function projectToWall(point: MapPoint, wall: WallDoc): MapPoint {
	const [a, b] = wallPoints(wall.c);
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx ** 2 + dy ** 2 || 1)));
	return { x: a.x + t * dx, y: a.y + t * dy };
}

export function snapWallPoint(
	point: MapPoint,
	walls: readonly WallDoc[],
	gridSnap: (point: MapPoint) => MapPoint,
	radius: number,
	disabled: boolean,
): MapPoint {
	if (disabled) return point;
	let closest: MapPoint | undefined;
	for (const wall of walls) for (const endpoint of wallPoints(wall.c)) {
		const gap = distance(point, endpoint);
		if (gap <= radius) {
			closest = endpoint;
			radius = gap;
		}
	}
	return closest ?? gridSnap(point);
}

export function doorIconVisible(wall: WallDoc, gm: boolean, canSee: (point: MapPoint) => boolean, radius: number) {
	if (wall.door === "none" || (!gm && wall.door === "secret")) return false;
	if (gm) return true;
	const [a, b] = wallPoints(wall.c);
	const x = (a.x + b.x) / 2;
	const y = (a.y + b.y) / 2;
	return [{ x, y }, { x: x - radius, y }, { x: x + radius, y }, { x, y: y - radius }, { x, y: y + radius }].some(canSee);
}
