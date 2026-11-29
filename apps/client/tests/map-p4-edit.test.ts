import { expect, test } from "bun:test";
import { AmbientSoundData, LightData, WallData, type WallDoc } from "@cogm/shared";
import { doorIconVisible, snapWallPoint, wallSegment, wallTypePatches } from "../src/features/map/edit/edit-model";
import { resolveToolbar } from "../src/features/map/toolbar/toolbar-model";

const p = (x: number, y: number) => ({ x, y });
const wall = (id: string, data: Partial<WallDoc> = {}): WallDoc => ({
	...WallData.parse({ c: [12, 10, 12, 30], ...data }), id, sort: 0, hidden: false, createdBy: null,
});

test("wall snap prioritizes existing endpoints and can be bypassed", () => {
	const walls = [wall("a")];
	const grid = () => p(10, 10);
	expect(snapWallPoint(p(13, 10), walls, grid, 3, false)).toEqual(p(12, 10));
	expect(snapWallPoint(p(16, 10), walls, grid, 3, false)).toEqual(p(10, 10));
	expect(snapWallPoint(p(13, 10), walls, grid, 3, true)).toEqual(p(13, 10));
});

test("chain construction shares endpoints and skips zero-length segments", () => {
	const a = p(0, 0), b = p(10, 0), c = p(10, 10);
	expect(wallSegment(a, a, "normal")).toBeNull();
	expect(wallSegment(a, b, "normal")?.c).toEqual([0, 0, 10, 0]);
	expect(wallSegment(b, c, "door")).toMatchObject({ c: [10, 0, 10, 10], door: "door" });
});

test("batch wall type changes reset restriction fields and keep existing door state for the same type", () => {
	const walls = [wall("a", { door: "door", ds: "locked" }), wall("b", { move: "none", sight: "limited" })];
	expect(wallTypePatches(walls, "door")).toMatchObject([
		{ id: "a", door: "door", ds: "locked" },
		{ id: "b", door: "door", ds: "closed", sight: "normal", move: "normal" },
	]);
	expect(wallTypePatches(walls, "window")[0]).toMatchObject({ door: "none", ds: "closed", sight: "proximity" });
});

test("door icon respects vision at the boundary and only GM sees secret doors", () => {
	const door = wall("regular", { door: "door" });
	const visible = ({ x }: { x: number }) => x < 11;
	expect(doorIconVisible(door, false, visible, 0)).toBe(false);
	expect(doorIconVisible(door, false, visible, 2)).toBe(true);
	expect(doorIconVisible({ ...door, door: "secret" }, false, visible, 2)).toBe(false);
	expect(doorIconVisible({ ...door, door: "secret" }, true, () => false, 2)).toBe(true);
});

test("source draft validation accepts darkness sources and enforces ordered ranges", () => {
	expect(LightData.safeParse({ x: 1, y: 2, luminosity: -0.8 }).success).toBe(true);
	expect(LightData.safeParse({ x: 1, y: 2, darkness: { min: 0.8, max: 0.4 } }).success).toBe(false);
	expect(AmbientSoundData.safeParse({ x: 1, y: 2, assetId: "audio", radius: 5 }).success).toBe(true);
	expect(AmbientSoundData.safeParse({ x: 1, y: 2, assetId: "audio", radius: -1 }).success).toBe(false);
});

test("player toolbar never exposes GM editors even with permissive create flags", () => {
	const modes = ["wall", "light", "sound", "region"] as const;
	const toolbar = resolveToolbar({ permissions: { isGm: false, canCreate: () => true }, hasTempChannel: true }, { modes });
	expect(toolbar.modes).toEqual(["select"]);
});
