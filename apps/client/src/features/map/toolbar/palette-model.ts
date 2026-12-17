import {
	MAX_SCENE_DOCS_PER_COMMAND,
	SCENE_DOC_DATA,
	type SceneDoc,
} from "@cogm/shared";
import type {
	SceneDocPatch,
	SceneDocPermissions,
} from "../store/scene-doc-store";
import type { PlaceableKind } from "./placeable-search";

export const PALETTE_KINDS = [
	"lights",
	"walls",
	"ambientSounds",
	"tiles",
	"regions",
] as const satisfies readonly PlaceableKind[];
export type PaletteKind = (typeof PALETTE_KINDS)[number];

export function isPaletteKind(kind: string): kind is PaletteKind {
	return (PALETTE_KINDS as readonly string[]).includes(kind);
}

export type PaletteFieldValue = string | number | boolean | null;

export interface PaletteFieldOption {
	readonly value: string;
	readonly labelKey: string;
}

export interface PaletteFieldDefinition {
	readonly id: string;
	readonly type: "number" | "boolean" | "select";
	readonly labelKey: string;
	readonly nullable?: boolean;
	readonly min?: number;
	readonly max?: number;
	readonly step?: number | "any";
	readonly integer?: boolean;
	readonly options?: readonly PaletteFieldOption[];
	apply(
		doc: SceneDoc,
		patch: Record<string, unknown>,
		value: PaletteFieldValue,
	): void;
}

interface NumberFieldOptions {
	nullable?: boolean;
	min?: number;
	max?: number;
	step?: number | "any";
	integer?: boolean;
}

function numberField(
	id: string,
	key: string,
	labelKey: string,
	options: NumberFieldOptions = {},
): PaletteFieldDefinition {
	return {
		id,
		type: "number",
		labelKey,
		...options,
		apply: (_doc, patch, value) => {
			patch[key] = value;
		},
	};
}

function booleanField(
	id: string,
	key: string,
	labelKey: string,
): PaletteFieldDefinition {
	return {
		id,
		type: "boolean",
		labelKey,
		apply: (_doc, patch, value) => {
			patch[key] = value;
		},
	};
}

function selectField(
	id: string,
	key: string,
	labelKey: string,
	options: readonly PaletteFieldOption[],
): PaletteFieldDefinition {
	return {
		id,
		type: "select",
		labelKey,
		options,
		apply: (_doc, patch, value) => {
			patch[key] = value;
		},
	};
}

function nestedNumberField(
	id: string,
	container: string,
	key: string,
	labelKey: string,
	options: NumberFieldOptions,
): PaletteFieldDefinition {
	return {
		id,
		type: "number",
		labelKey,
		...options,
		apply: (doc, patch, value) => {
			const source = doc as unknown as Record<string, unknown>;
			const docContainer = source[container] as Record<string, unknown> | undefined;
			const patchContainer = patch[container] as Record<string, unknown> | undefined;
			patch[container] = {
				...(docContainer ?? {}),
				...(patchContainer ?? {}),
				[key]: value,
			};
		},
	};
}

const MOVE_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "none", labelKey: "map.palette.option.moveNone" },
	{ value: "normal", labelKey: "map.palette.option.moveNormal" },
];

const SENSE_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "none", labelKey: "map.palette.option.senseNone" },
	{ value: "limited", labelKey: "map.palette.option.senseLimited" },
	{ value: "normal", labelKey: "map.palette.option.senseNormal" },
	{ value: "proximity", labelKey: "map.palette.option.senseProximity" },
];

const DIRECTION_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "both", labelKey: "map.palette.option.directionBoth" },
	{ value: "left", labelKey: "map.palette.option.directionLeft" },
	{ value: "right", labelKey: "map.palette.option.directionRight" },
];

const DOOR_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "none", labelKey: "map.palette.option.doorNone" },
	{ value: "door", labelKey: "map.palette.option.doorDoor" },
	{ value: "secret", labelKey: "map.palette.option.doorSecret" },
];

const DOOR_STATE_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "closed", labelKey: "map.palette.option.doorStateClosed" },
	{ value: "open", labelKey: "map.palette.option.doorStateOpen" },
	{ value: "locked", labelKey: "map.palette.option.doorStateLocked" },
];

const TILE_LAYER_OPTIONS: readonly PaletteFieldOption[] = [
	{ value: "below", labelKey: "map.palette.option.tileLayerBelow" },
	{ value: "overhead", labelKey: "map.palette.option.tileLayerOverhead" },
];

function regionDifficultTerrainField(): PaletteFieldDefinition {
	return {
		id: "difficultTerrain",
		type: "boolean",
		labelKey: "map.palette.field.difficultTerrain",
		apply: (doc, patch, value) => {
			const region = doc as SceneDoc<"regions">;
			const base = (patch.behaviors as SceneDoc<"regions">["behaviors"] | undefined) ?? region.behaviors;
			if (value === true) {
				if (!base.some((behavior) => behavior.type === "difficultTerrain")) {
					patch.behaviors = [...base, { type: "difficultTerrain", multiplier: 2 }];
				}
				return;
			}
			const next = base.filter((behavior) => behavior.type !== "difficultTerrain");
			if (next.length !== base.length) {
				patch.behaviors = next;
			}
		},
	};
}

export const PALETTE_FIELDS: Record<PaletteKind, readonly PaletteFieldDefinition[]> = {
	lights: [
		numberField("bright", "bright", "map.palette.field.bright", { min: 0, max: 100_000 }),
		numberField("dim", "dim", "map.palette.field.dim", { min: 0, max: 100_000 }),
		numberField("luminosity", "luminosity", "map.palette.field.luminosity", {
			min: -1,
			max: 1,
			step: 0.01,
		}),
		numberField("alpha", "alpha", "map.palette.field.alpha", {
			min: 0,
			max: 1,
			step: 0.01,
		}),
		numberField("angle", "angle", "map.palette.field.angle", { min: 1, max: 360 }),
		numberField("rotation", "rotation", "map.palette.field.rotation", {
			min: -3600,
			max: 3600,
		}),
		booleanField("walls", "walls", "map.palette.field.walls"),
	],
	walls: [
		selectField("move", "move", "map.palette.field.move", MOVE_OPTIONS),
		selectField("sight", "sight", "map.palette.field.sight", SENSE_OPTIONS),
		selectField("light", "light", "map.palette.field.light", SENSE_OPTIONS),
		selectField("sound", "sound", "map.palette.field.sound", SENSE_OPTIONS),
		selectField("direction", "direction", "map.palette.field.direction", DIRECTION_OPTIONS),
		selectField("door", "door", "map.palette.field.door", DOOR_OPTIONS),
		selectField("ds", "ds", "map.palette.field.ds", DOOR_STATE_OPTIONS),
		numberField("threshold", "threshold", "map.palette.field.threshold", { min: 0 }),
	],
	ambientSounds: [
		numberField("radius", "radius", "map.palette.field.radius", { min: 0, max: 100_000 }),
		numberField("volume", "volume", "map.palette.field.volume", {
			min: 0,
			max: 1,
			step: 0.01,
		}),
		booleanField("easing", "easing", "map.palette.field.easing"),
		booleanField("walls", "walls", "map.palette.field.walls"),
	],
	tiles: [
		selectField("layer", "layer", "map.palette.field.layer", TILE_LAYER_OPTIONS),
		booleanField("roof", "roof", "map.palette.field.roof"),
		numberField("alpha", "alpha", "map.palette.field.alpha", {
			min: 0,
			max: 1,
			step: 0.01,
		}),
		numberField("occlusionAlpha", "occlusionAlpha", "map.palette.field.occlusionAlpha", {
			min: 0,
			max: 1,
			step: 0.01,
		}),
		numberField("z", "z", "map.palette.field.z", {
			min: -1000,
			max: 1000,
			integer: true,
			step: 1,
		}),
		numberField("rotation", "rotation", "map.palette.field.rotation", {
			min: -3600,
			max: 3600,
		}),
	],
	regions: [
		nestedNumberField("elevationMin", "elevation", "min", "map.palette.field.elevationMin", {
			nullable: true,
			min: -1_000_000,
			max: 1_000_000,
		}),
		nestedNumberField("elevationMax", "elevation", "max", "map.palette.field.elevationMax", {
			nullable: true,
			min: -1_000_000,
			max: 1_000_000,
		}),
		regionDifficultTerrainField(),
	],
};

export function paletteFieldDefinition(
	kind: PaletteKind,
	fieldId: string,
): PaletteFieldDefinition | undefined {
	return PALETTE_FIELDS[kind].find((field) => field.id === fieldId);
}

export type PaletteFieldErrorReason = "empty" | "invalid" | "range" | "integer" | "option";

export type PaletteFieldValidation =
	| { ok: true; value: PaletteFieldValue }
	| { ok: false; reason: PaletteFieldErrorReason };

function validateFieldDefinition(
	def: PaletteFieldDefinition,
	raw: string,
): PaletteFieldValidation {
	const text = raw.trim();
	if (def.type === "number") {
		if (text.length === 0) {
			return def.nullable ? { ok: true, value: null } : { ok: false, reason: "empty" };
		}
		const parsed = Number(text);
		if (!Number.isFinite(parsed)) return { ok: false, reason: "invalid" };
		if (def.integer && !Number.isInteger(parsed)) return { ok: false, reason: "integer" };
		if (
			(def.min !== undefined && parsed < def.min) ||
			(def.max !== undefined && parsed > def.max)
		) {
			return { ok: false, reason: "range" };
		}
		return { ok: true, value: parsed };
	}
	if (def.type === "boolean") {
		if (text === "true") return { ok: true, value: true };
		if (text === "false") return { ok: true, value: false };
		return { ok: false, reason: text.length === 0 ? "empty" : "invalid" };
	}
	if (text.length === 0) return { ok: false, reason: "empty" };
	if (!def.options?.some((option) => option.value === text)) {
		return { ok: false, reason: "option" };
	}
	return { ok: true, value: text };
}

export function validatePaletteFieldInput(
	kind: PaletteKind,
	fieldId: string,
	raw: string,
): PaletteFieldValidation {
	const def = paletteFieldDefinition(kind, fieldId);
	if (!def) return { ok: false, reason: "invalid" };
	return validateFieldDefinition(def, raw);
}

export interface PaletteCompiledField {
	readonly id: string;
	readonly value: PaletteFieldValue;
}

export type PaletteCompileResult =
	| { ok: true; fields: readonly PaletteCompiledField[] }
	| { ok: false; fieldId: string; reason: PaletteFieldErrorReason };

export function compilePaletteFields(
	kind: PaletteKind,
	enabledFieldIds: ReadonlySet<string>,
	drafts: Readonly<Record<string, string>>,
): PaletteCompileResult {
	const compiled: PaletteCompiledField[] = [];
	for (const def of PALETTE_FIELDS[kind]) {
		if (!enabledFieldIds.has(def.id)) continue;
		const validation = validateFieldDefinition(def, drafts[def.id] ?? "");
		if (!validation.ok) {
			return { ok: false, fieldId: def.id, reason: validation.reason };
		}
		compiled.push({ id: def.id, value: validation.value });
	}
	return { ok: true, fields: compiled };
}

export type PalettePlanError =
	| { code: "NO_SELECTION" }
	| { code: "NO_FIELDS" }
	| { code: "FIELD_INPUT"; fieldId: string; reason: PaletteFieldErrorReason }
	| { code: "MISSING_DOC"; ids: readonly string[] }
	| { code: "FORBIDDEN"; ids: readonly string[] }
	| { code: "INVALID_DATA"; id: string }
	| { code: "LIMIT_EXCEEDED"; count: number; limit: number };

export interface PalettePropertyPlanOk {
	ok: true;
	patches: SceneDocPatch<PlaceableKind>[];
	affectedCount: number;
	selectedCount: number;
	unchangedCount: number;
	fieldIds: readonly string[];
}

export type PalettePropertyPlan =
	| PalettePropertyPlanOk
	| { ok: false; error: PalettePlanError };

type PalettePermissions = Pick<SceneDocPermissions, "isGm" | "canUpdate">;

export function planPalettePropertyUpdate(input: {
	kind: PaletteKind;
	selectedIds: readonly string[];
	docs: readonly SceneDoc[];
	enabledFieldIds: ReadonlySet<string>;
	drafts: Readonly<Record<string, string>>;
	permissions: PalettePermissions;
}): PalettePropertyPlan {
	const ids = Array.from(new Set(input.selectedIds));
	if (ids.length === 0) {
		return { ok: false, error: { code: "NO_SELECTION" } };
	}
	const compiled = compilePaletteFields(
		input.kind,
		input.enabledFieldIds,
		input.drafts,
	);
	if (!compiled.ok) {
		return {
			ok: false,
			error: { code: "FIELD_INPUT", fieldId: compiled.fieldId, reason: compiled.reason },
		};
	}
	if (compiled.fields.length === 0) {
		return { ok: false, error: { code: "NO_FIELDS" } };
	}
	const defs = new Map(
		PALETTE_FIELDS[input.kind].map((def) => [def.id, def] as const),
	);
	const docsById = new Map(input.docs.map((doc) => [doc.id, doc] as const));
	const missing = ids.filter((id) => !docsById.has(id));
	if (missing.length > 0) {
		return { ok: false, error: { code: "MISSING_DOC", ids: missing } };
	}
	const forbidden: string[] = [];
	const patches: SceneDocPatch<PlaceableKind>[] = [];
	let unchangedCount = 0;
	for (const id of ids) {
		const doc = docsById.get(id) as SceneDoc;
		const patch: Record<string, unknown> = {};
		for (const field of compiled.fields) {
			const def = defs.get(field.id);
			if (def) def.apply(doc, patch, field.value);
		}
		const keys = Object.keys(patch);
		if (
			!input.permissions.isGm ||
			!input.permissions.canUpdate(input.kind, doc as SceneDoc<typeof input.kind>, keys)
		) {
			forbidden.push(id);
			continue;
		}
		const parsedBefore = SCENE_DOC_DATA[input.kind].safeParse(doc);
		const parsedAfter = SCENE_DOC_DATA[input.kind].safeParse({ ...doc, ...patch });
		if (!parsedAfter.success) {
			return { ok: false, error: { code: "INVALID_DATA", id } };
		}
		const changed =
			keys.length > 0 &&
			(!parsedBefore.success ||
				JSON.stringify(parsedBefore.data) !== JSON.stringify(parsedAfter.data));
		if (!changed) {
			unchangedCount += 1;
			continue;
		}
		patches.push({ id, ...patch } as SceneDocPatch<PlaceableKind>);
	}
	if (forbidden.length > 0) {
		return { ok: false, error: { code: "FORBIDDEN", ids: forbidden } };
	}
	if (patches.length > MAX_SCENE_DOCS_PER_COMMAND) {
		return {
			ok: false,
			error: {
				code: "LIMIT_EXCEEDED",
				count: patches.length,
				limit: MAX_SCENE_DOCS_PER_COMMAND,
			},
		};
	}
	return {
		ok: true,
		patches,
		affectedCount: patches.length,
		selectedCount: ids.length,
		unchangedCount,
		fieldIds: compiled.fields.map((field) => field.id),
	};
}

export interface PaletteVisibilityGroup {
	readonly kind: PlaceableKind;
	readonly patches: SceneDocPatch<PlaceableKind>[];
}

export interface PaletteVisibilityOverLimit {
	readonly kind: PlaceableKind;
	readonly count: number;
	readonly limit: number;
}

export interface PaletteVisibilityPlan {
	readonly groups: readonly PaletteVisibilityGroup[];
	readonly affectedCount: number;
	readonly unchangedCount: number;
	readonly missingIds: readonly string[];
	readonly forbiddenIds: readonly string[];
	readonly overLimit: readonly PaletteVisibilityOverLimit[];
}

export function planPaletteVisibilityUpdate(input: {
	selected: readonly { readonly kind: PlaceableKind; readonly id: string }[];
	docsByKind: ReadonlyMap<PlaceableKind, readonly SceneDoc[]>;
	targetHidden: boolean;
	permissions: PalettePermissions;
}): PaletteVisibilityPlan {
	const groups = new Map<PlaceableKind, SceneDocPatch<PlaceableKind>[]>();
	const seen = new Set<string>();
	const missingIds: string[] = [];
	const forbiddenIds: string[] = [];
	let affectedCount = 0;
	let unchangedCount = 0;
	for (const item of input.selected) {
		const key = `${item.kind}:${item.id}`;
		if (seen.has(key)) continue;
		seen.add(key);
		const docs = input.docsByKind.get(item.kind) ?? [];
		const doc = docs.find((candidate) => candidate.id === item.id);
		if (!doc) {
			missingIds.push(item.id);
			continue;
		}
		if (
			!input.permissions.isGm ||
			!input.permissions.canUpdate(
				item.kind,
				doc as SceneDoc<typeof item.kind>,
				["hidden"],
			)
		) {
			forbiddenIds.push(item.id);
			continue;
		}
		if (Boolean(doc.hidden) === input.targetHidden) {
			unchangedCount += 1;
			continue;
		}
		const patches = groups.get(item.kind) ?? [];
		patches.push({ id: item.id, hidden: input.targetHidden } as SceneDocPatch<PlaceableKind>);
		groups.set(item.kind, patches);
		affectedCount += 1;
	}
	const orderedGroups = Array.from(groups.entries()).map(([kind, patches]) => ({
		kind,
		patches,
	}));
	const overLimit = orderedGroups
		.filter((group) => group.patches.length > MAX_SCENE_DOCS_PER_COMMAND)
		.map((group) => ({
			kind: group.kind,
			count: group.patches.length,
			limit: MAX_SCENE_DOCS_PER_COMMAND,
		}));
	return {
		groups: orderedGroups,
		affectedCount,
		unchangedCount,
		missingIds,
		forbiddenIds,
		overLimit,
	};
}
