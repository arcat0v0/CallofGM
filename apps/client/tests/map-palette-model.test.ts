import { describe, expect, test } from "bun:test";
import {
	AmbientSoundData,
	LightData,
	MAX_SCENE_DOCS_PER_COMMAND,
	RegionData,
	TileData,
	WallData,
	type SceneActor,
	type SceneDoc,
} from "@cogm/shared";
import {
	compilePaletteFields,
	PALETTE_FIELDS,
	PALETTE_KINDS,
	planPalettePropertyUpdate,
	planPaletteVisibilityUpdate,
	validatePaletteFieldInput,
} from "../src/features/map/toolbar/palette-model";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import type { PlaceableKind } from "../src/features/map/toolbar/placeable-search";

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
const metadata = { sort: 0, hidden: false, createdBy: null, levelId: null };

function gmPermissions() {
	return createScenePermissions(GM, { allowPlayerDrawings: true });
}

function light(
	id: string,
	data: Partial<SceneDoc<"lights">> = {},
): SceneDoc<"lights"> {
	return {
		...LightData.parse({ x: 10, y: 20, bright: 10, dim: 20 }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"lights">;
}

function wall(
	id: string,
	data: Partial<SceneDoc<"walls">> = {},
): SceneDoc<"walls"> {
	return {
		...WallData.parse({ c: [0, 0, 100, 0], door: "door", ds: "closed" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"walls">;
}

function sound(
	id: string,
	data: Partial<SceneDoc<"ambientSounds">> = {},
): SceneDoc<"ambientSounds"> {
	return {
		...AmbientSoundData.parse({ x: 0, y: 0, radius: 30, assetId: "assets/rain.ogg" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"ambientSounds">;
}

function tile(
	id: string,
	data: Partial<SceneDoc<"tiles">> = {},
): SceneDoc<"tiles"> {
	return {
		...TileData.parse({ x: 0, y: 0, width: 100, height: 100, img: "assets/rock.png" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"tiles">;
}

function region(
	id: string,
	data: Partial<SceneDoc<"regions">> = {},
): SceneDoc<"regions"> {
	return {
		...RegionData.parse({
			shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }],
		}),
		...metadata,
		id,
		...data,
	} as SceneDoc<"regions">;
}

describe("palette field validation", () => {
	test("validates numeric boundaries, integers, nullable values and options", () => {
		expect(validatePaletteFieldInput("lights", "bright", "")).toEqual({
			ok: false,
			reason: "empty",
		});
		expect(validatePaletteFieldInput("lights", "bright", "abc")).toEqual({
			ok: false,
			reason: "invalid",
		});
		expect(validatePaletteFieldInput("lights", "bright", "-1")).toEqual({
			ok: false,
			reason: "range",
		});
		expect(validatePaletteFieldInput("lights", "bright", " 12.5 ")).toEqual({
			ok: true,
			value: 12.5,
		});
		expect(validatePaletteFieldInput("lights", "alpha", "1.01")).toEqual({
			ok: false,
			reason: "range",
		});
		expect(validatePaletteFieldInput("tiles", "z", "1.5")).toEqual({
			ok: false,
			reason: "integer",
		});
		expect(validatePaletteFieldInput("tiles", "z", "1001")).toEqual({
			ok: false,
			reason: "range",
		});
		expect(validatePaletteFieldInput("tiles", "z", "-1000")).toEqual({
			ok: true,
			value: -1000,
		});
		expect(validatePaletteFieldInput("walls", "door", "secret")).toEqual({
			ok: true,
			value: "secret",
		});
		expect(validatePaletteFieldInput("walls", "door", "window")).toEqual({
			ok: false,
			reason: "option",
		});
		expect(validatePaletteFieldInput("walls", "threshold", "0")).toEqual({
			ok: true,
			value: 0,
		});
		expect(validatePaletteFieldInput("ambientSounds", "walls", "true")).toEqual({
			ok: true,
			value: true,
		});
		expect(validatePaletteFieldInput("ambientSounds", "walls", "false")).toEqual({
			ok: true,
			value: false,
		});
		expect(validatePaletteFieldInput("ambientSounds", "walls", "")).toEqual({
			ok: false,
			reason: "empty",
		});
		expect(validatePaletteFieldInput("regions", "elevationMin", "")).toEqual({
			ok: true,
			value: null,
		});
		expect(validatePaletteFieldInput("regions", "elevationMin", "2000000")).toEqual({
			ok: false,
			reason: "range",
		});
	});

	test("compiles only enabled fields in definition order", () => {
		const compiled = compilePaletteFields(
			"lights",
			new Set(["dim", "bright"]),
			{ bright: "30", dim: "40", alpha: "not-used" },
		);
		expect(compiled).toEqual({
			ok: true,
			fields: [
				{ id: "bright", value: 30 },
				{ id: "dim", value: 40 },
			],
		});
		expect(compilePaletteFields("lights", new Set(), {})).toEqual({
			ok: true,
			fields: [],
		});
		expect(
			compilePaletteFields("lights", new Set(["bright", "dim"]), {
				bright: "30",
				dim: "",
			}),
		).toEqual({ ok: false, fieldId: "dim", reason: "empty" });
		expect(PALETTE_KINDS).toEqual([
			"lights",
			"walls",
			"ambientSounds",
			"tiles",
			"regions",
		]);
		for (const kind of PALETTE_KINDS) {
			expect(PALETTE_FIELDS[kind].length).toBeGreaterThan(0);
		}
	});
});

describe("palette property plan", () => {
	test("patches only checked fields and never overwrites hidden or untouched data", () => {
		const docs = [
			light("l1", { bright: 10, dim: 20, hidden: true, sort: 7, createdBy: "gm" }),
			light("l2", { bright: 10, dim: 20 }),
		];
		const plan = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: ["l1", "l2"],
			docs,
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "35", dim: "999" },
			permissions: gmPermissions(),
		});
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(plan.affectedCount).toBe(2);
		expect(plan.selectedCount).toBe(2);
		expect(plan.unchangedCount).toBe(0);
		expect(plan.fieldIds).toEqual(["bright"]);
		expect(plan.patches).toEqual([
			{ id: "l1", bright: 35 },
			{ id: "l2", bright: 35 },
		]);
		expect(Object.keys(plan.patches[0] as object).sort()).toEqual(["bright", "id"]);
	});

	test("skips unchanged documents and reports zero affected", () => {
		const plan = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: ["l1", "l2"],
			docs: [light("l1", { bright: 10, dim: 20 }), light("l2", { bright: 10, dim: 20 })],
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "10" },
			permissions: gmPermissions(),
		});
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(plan.affectedCount).toBe(0);
		expect(plan.unchangedCount).toBe(2);
		expect(plan.patches).toEqual([]);
	});

	test("preserves nested sibling fields, behaviors and other collections", () => {
		const docs = [
			region("r1", {
				elevation: { min: 1, max: 5 },
				behaviors: [
					{ type: "difficultTerrain", multiplier: 3 },
					{ type: "suppressWeather" },
				],
				hidden: true,
				sort: 9,
			}),
		];
		const plan = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r1"],
			docs,
			enabledFieldIds: new Set(["elevationMin"]),
			drafts: { elevationMin: "2" },
			permissions: gmPermissions(),
		});
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(plan.patches).toEqual([
			{ id: "r1", elevation: { min: 2, max: 5 } },
		]);
		expect(Object.keys(plan.patches[0] as object).sort()).toEqual(["elevation", "id"]);

		const clearMax = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r1"],
			docs,
			enabledFieldIds: new Set(["elevationMax"]),
			drafts: { elevationMax: "" },
			permissions: gmPermissions(),
		});
		expect(clearMax.ok).toBe(true);
		if (clearMax.ok) {
			expect(clearMax.patches).toEqual([
				{ id: "r1", elevation: { min: 1, max: null } },
			]);
		}

		const plainRegion = region("r2");
		const added = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r2"],
			docs: [plainRegion],
			enabledFieldIds: new Set(["difficultTerrain"]),
			drafts: { difficultTerrain: "true" },
			permissions: gmPermissions(),
		});
		expect(added.ok).toBe(true);
		if (added.ok) {
			expect(added.patches).toEqual([
				{
					id: "r2",
					behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
				},
			]);
		}

		const removed = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r1"],
			docs,
			enabledFieldIds: new Set(["difficultTerrain"]),
			drafts: { difficultTerrain: "false" },
			permissions: gmPermissions(),
		});
		expect(removed.ok).toBe(true);
		if (removed.ok) {
			expect(removed.patches).toEqual([
				{ id: "r1", behaviors: [{ type: "suppressWeather" }] },
			]);
		}

		const unchanged = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r1"],
			docs,
			enabledFieldIds: new Set(["difficultTerrain"]),
			drafts: { difficultTerrain: "true" },
			permissions: gmPermissions(),
		});
		expect(unchanged.ok).toBe(true);
		if (unchanged.ok) {
			expect(unchanged.affectedCount).toBe(0);
			expect(unchanged.unchangedCount).toBe(1);
		}
	});

	test("keeps legacy documents editable without writing unselected defaults", () => {
		const legacy = {
			id: "legacy",
			bright: 5,
			dim: 0,
			x: 0,
			y: 0,
		} as unknown as SceneDoc<"lights">;
		const plan = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: ["legacy"],
			docs: [legacy],
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "12" },
			permissions: gmPermissions(),
		});
		expect(plan.ok).toBe(true);
		if (!plan.ok) return;
		expect(plan.patches).toEqual([{ id: "legacy", bright: 12 }]);
		expect(Object.keys(plan.patches[0] as object).sort()).toEqual(["bright", "id"]);
	});

	test("enforces the shared command limit on actual property patches at 200 and 201", () => {
		const limit = MAX_SCENE_DOCS_PER_COMMAND;
		const makeLights = (count: number) =>
			Array.from({ length: count }, (_, index) => light(`l${index}`, { bright: 10 }));
		const docsAtLimit = makeLights(limit);
		const atLimit = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: docsAtLimit.map((doc) => doc.id),
			docs: docsAtLimit,
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "20" },
			permissions: gmPermissions(),
		});
		expect(atLimit.ok).toBe(true);
		if (atLimit.ok) {
			expect(atLimit.patches).toHaveLength(limit);
			expect(atLimit.affectedCount).toBe(limit);
		}
		const partlyUnchanged = makeLights(limit + 1);
		partlyUnchanged[limit] = light(`l${limit}`, { bright: 20 });
		const allowed = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: partlyUnchanged.map((doc) => doc.id),
			docs: partlyUnchanged,
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "20" },
			permissions: gmPermissions(),
		});
		expect(allowed.ok).toBe(true);
		if (allowed.ok) {
			expect(allowed.affectedCount).toBe(limit);
			expect(allowed.patches).toHaveLength(limit);
		}
		const docsOver = makeLights(limit + 1);
		const over = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: docsOver.map((doc) => doc.id),
			docs: docsOver,
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "20" },
			permissions: gmPermissions(),
		});
		expect(over).toEqual({
			ok: false,
			error: { code: "LIMIT_EXCEEDED", count: limit + 1, limit },
		});
	});

	test("rejects missing documents, invalid data and forbidden permissions without partial patches", () => {
		const docs = [light("l1"), region("r1", { elevation: { min: 0, max: 5 } })];
		const missing = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: ["l1", "gone"],
			docs: [docs[0] as SceneDoc],
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "20" },
			permissions: gmPermissions(),
		});
		expect(missing).toEqual({
			ok: false,
			error: { code: "MISSING_DOC", ids: ["gone"] },
		});
		const invalid = planPalettePropertyUpdate({
			kind: "regions",
			selectedIds: ["r1"],
			docs: [docs[1] as SceneDoc],
			enabledFieldIds: new Set(["elevationMin"]),
			drafts: { elevationMin: "10" },
			permissions: gmPermissions(),
		});
		expect(invalid).toEqual({
			ok: false,
			error: { code: "INVALID_DATA", id: "r1" },
		});
		const forbidden = planPalettePropertyUpdate({
			kind: "lights",
			selectedIds: ["l1"],
			docs: [docs[0] as SceneDoc],
			enabledFieldIds: new Set(["bright"]),
			drafts: { bright: "20" },
			permissions: createScenePermissions(PLAYER, { allowPlayerDrawings: true }),
		});
		expect(forbidden).toEqual({
			ok: false,
			error: { code: "FORBIDDEN", ids: ["l1"] },
		});
		expect(
			planPalettePropertyUpdate({
				kind: "lights",
				selectedIds: [],
				docs: [],
				enabledFieldIds: new Set(["bright"]),
				drafts: { bright: "20" },
				permissions: gmPermissions(),
			}),
		).toEqual({ ok: false, error: { code: "NO_SELECTION" } });
		expect(
			planPalettePropertyUpdate({
				kind: "lights",
				selectedIds: ["l1"],
				docs: [docs[0] as SceneDoc],
				enabledFieldIds: new Set(),
				drafts: {},
				permissions: gmPermissions(),
			}),
		).toEqual({ ok: false, error: { code: "NO_FIELDS" } });
		expect(
			planPalettePropertyUpdate({
				kind: "lights",
				selectedIds: ["l1"],
				docs: [docs[0] as SceneDoc],
				enabledFieldIds: new Set(["bright"]),
				drafts: { bright: "bad" },
				permissions: gmPermissions(),
			}),
		).toEqual({
			ok: false,
			error: { code: "FIELD_INPUT", fieldId: "bright", reason: "invalid" },
		});
	});
});

describe("palette visibility plan", () => {
	test("validates actual visibility patch groups at 200 and 201 for hide and show", () => {
		const limit = MAX_SCENE_DOCS_PER_COMMAND;
		const makeLights = (count: number, hidden = false) =>
			Array.from({ length: count }, (_, index) =>
				light(`l${index}`, { hidden }),
			);
		const atLimit = makeLights(limit);
		const atLimitPlan = planPaletteVisibilityUpdate({
			selected: atLimit.map((doc) => ({ kind: "lights" as const, id: doc.id })),
			docsByKind: new Map<PlaceableKind, readonly SceneDoc[]>([
				["lights", atLimit],
			]),
			targetHidden: true,
			permissions: gmPermissions(),
		});
		expect(atLimitPlan.overLimit).toEqual([]);
		expect(atLimitPlan.groups[0]?.patches).toHaveLength(limit);
		expect(atLimitPlan.affectedCount).toBe(limit);

		const partlyUnchanged = makeLights(limit + 1);
		partlyUnchanged[limit] = light(`l${limit}`, { hidden: true });
		const allowed = planPaletteVisibilityUpdate({
			selected: partlyUnchanged.map((doc) => ({
				kind: "lights" as const,
				id: doc.id,
			})),
			docsByKind: new Map<PlaceableKind, readonly SceneDoc[]>([
				["lights", partlyUnchanged],
			]),
			targetHidden: true,
			permissions: gmPermissions(),
		});
		expect(allowed.overLimit).toEqual([]);
		expect(allowed.affectedCount).toBe(limit);

		const overLights = makeLights(limit + 1);
		const over = planPaletteVisibilityUpdate({
			selected: [
				...overLights.map((doc) => ({ kind: "lights" as const, id: doc.id })),
				{ kind: "walls" as const, id: "w1" },
			],
			docsByKind: new Map<PlaceableKind, readonly SceneDoc[]>([
				["lights", overLights],
				["walls", [wall("w1")]],
			]),
			targetHidden: true,
			permissions: gmPermissions(),
		});
		expect(over.overLimit).toEqual([
			{ kind: "lights", count: limit + 1, limit },
		]);
		expect(over.groups.map((group) => group.kind)).toEqual(["lights", "walls"]);
		expect(over.affectedCount).toBe(limit + 2);

		const hiddenOver = makeLights(limit + 1, true);
		const showOver = planPaletteVisibilityUpdate({
			selected: hiddenOver.map((doc) => ({ kind: "lights" as const, id: doc.id })),
			docsByKind: new Map<PlaceableKind, readonly SceneDoc[]>([
				["lights", hiddenOver],
			]),
			targetHidden: false,
			permissions: gmPermissions(),
		});
		expect(showOver.overLimit).toEqual([
			{ kind: "lights", count: limit + 1, limit },
		]);
	});

	test("groups changed documents by kind and skips unchanged, missing or forbidden ones", () => {
		const docsByKind = new Map([
			[
				"lights" as const,
				[
					light("l1", { hidden: true, sort: 4 }),
					light("l2", { hidden: false }),
				] as readonly SceneDoc[],
			],
			["walls" as const, [wall("w1", { hidden: false })] as readonly SceneDoc[]],
		]);
		const hide = planPaletteVisibilityUpdate({
			selected: [
				{ kind: "lights", id: "l1" },
				{ kind: "lights", id: "l2" },
				{ kind: "walls", id: "w1" },
			],
			docsByKind,
			targetHidden: true,
			permissions: gmPermissions(),
		});
		expect(hide.affectedCount).toBe(2);
		expect(hide.unchangedCount).toBe(1);
		expect(hide.missingIds).toEqual([]);
		expect(hide.forbiddenIds).toEqual([]);
		expect(hide.groups).toEqual([
			{ kind: "lights", patches: [{ id: "l2", hidden: true }] },
			{ kind: "walls", patches: [{ id: "w1", hidden: true }] },
		]);
		const show = planPaletteVisibilityUpdate({
			selected: [
				{ kind: "lights", id: "l1" },
				{ kind: "lights", id: "l2" },
				{ kind: "walls", id: "w1" },
				{ kind: "walls", id: "gone" },
			],
			docsByKind,
			targetHidden: false,
			permissions: gmPermissions(),
		});
		expect(show.groups).toEqual([
			{ kind: "lights", patches: [{ id: "l1", hidden: false }] },
		]);
		expect(show.affectedCount).toBe(1);
		expect(show.missingIds).toEqual(["gone"]);

		const forbidden = planPaletteVisibilityUpdate({
			selected: [{ kind: "lights", id: "l1" }],
			docsByKind,
			targetHidden: false,
			permissions: createScenePermissions(PLAYER, { allowPlayerDrawings: true }),
		});
		expect(forbidden.forbiddenIds).toEqual(["l1"]);
		expect(forbidden.affectedCount).toBe(0);
		expect(forbidden.groups).toEqual([]);
	});
});
