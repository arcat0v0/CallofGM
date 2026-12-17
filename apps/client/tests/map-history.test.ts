import { describe, expect, test } from "bun:test";
import {
	AmbientSoundData,
	DrawingData,
	defaultMapConfig,
	FogRevealData,
	LightData,
	type MapConfig,
	NoteData,
	RegionData,
	type SceneDoc,
	type SceneDocCollection,
	type SceneDocPolicyContext,
	TemplateData,
	TileData,
	TokenData,
	WallData,
} from "@cogm/shared";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import {
	getMapHistory,
	MAX_MAP_HISTORY_ENTRIES,
	type MapHistory,
} from "../src/features/map/store/map-history";
import {
	parseMapHistoryShortcut,
	resolveMapHistoryShortcut,
} from "../src/features/map/store/map-history-shortcuts";
import { ModuleSceneDocStore } from "../src/features/map/store/module-scene-doc-store";
import {
	createScenePermissions,
	type SceneDocCreateInput,
	type SceneDocPatch,
	type SceneDocStore,
	type SceneDocStoreChange,
	type SceneTempChannel,
} from "../src/features/map/store/scene-doc-store";

const GM = {
	isGm: true,
	userId: "gm",
	seatRole: null,
	characterId: null,
} as const;
const PLAYER = {
	isGm: false,
	userId: "u1",
	seatRole: "pc",
	characterId: "c1",
} as const;

const configured = defaultMapConfig({
	levels: [{ id: "upper", name: "二楼", bottom: 10, top: 30 }],
});

const EMPTY_COLLECTIONS = (): Record<SceneDocCollection, SceneDoc[]> => ({
	tokens: [],
	tiles: [],
	drawings: [],
	templates: [],
	notes: [],
	fogReveals: [],
	walls: [],
	lights: [],
	regions: [],
	ambientSounds: [],
});

function normalizeData(
	collection: SceneDocCollection,
	input: Record<string, unknown>,
): Record<string, unknown> {
	const {
		id: _id,
		sort: _sort,
		hidden: _hidden,
		createdBy: _createdBy,
		spawn: _spawn,
		...data
	} = input;
	switch (collection) {
		case "tokens":
			return TokenData.parse(data);
		case "tiles":
			return TileData.parse(data);
		case "drawings":
			return DrawingData.parse(data);
		case "templates":
			return TemplateData.parse(data);
		case "notes":
			return NoteData.parse(data);
		case "fogReveals":
			return FogRevealData.parse(data);
		case "walls":
			return WallData.parse(data);
		case "lights":
			return LightData.parse(data);
		case "regions":
			return RegionData.parse(data);
		case "ambientSounds":
			return AmbientSoundData.parse(data);
	}
}

class FakeSource implements SceneDocStore {
	readonly kind = "session" as const;
	readonly temp: SceneTempChannel | null = null;
	permissions = createScenePermissions(GM, {
		allowPlayerDrawings: true,
	});
	private listeners = new Set<(change: SceneDocStoreChange) => void>();
	private collections = EMPTY_COLLECTIONS();
	private nextId = 1;
	private config: MapConfig;
	createCalls: Array<{
		collection: SceneDocCollection;
		docs: readonly Record<string, unknown>[];
	}> = [];
	updateCalls: Array<{
		collection: SceneDocCollection;
		patches: readonly Record<string, unknown>[];
	}> = [];
	removeCalls: Array<{
		collection: SceneDocCollection;
		ids: readonly string[];
	}> = [];
	deletedTokenInstances: string[] = [];
	failNextCreate: Error | null = null;
	failNextUpdate: Error | null = null;
	failNextRemove: Error | null = null;
	holdNextUpdate: Promise<void> | null = null;
	onUpdateEntered: (() => void) | null = null;
	skipNextUpdate = false;
	afterUpdate: (() => void) | null = null;
	afterToggleDoor: (() => void) | null = null;

	constructor(config: MapConfig = defaultMapConfig()) {
		this.config = config;
	}

	setPermissions(
		actor: typeof GM | typeof PLAYER,
		policy: SceneDocPolicyContext = {
			allowPlayerDrawings: true,
		},
	) {
		this.permissions = createScenePermissions(actor, policy);
	}

	emitChange(change: SceneDocStoreChange): void {
		for (const listener of [...this.listeners]) {
			listener(change);
		}
	}

	getSceneId(): string | null {
		return "scene-1";
	}

	getSceneName(): string | null {
		return "洞穴";
	}

	getMapConfig(): MapConfig | null {
		return this.config;
	}

	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[] {
		return this.collections[collection] as unknown as readonly SceneDoc<C>[];
	}

	getDoc<C extends SceneDocCollection>(
		collection: C,
		id: string,
	): SceneDoc<C> | undefined {
		return this.collections[collection].find(
			(doc) => doc.id === id,
		) as unknown as SceneDoc<C> | undefined;
	}

	subscribe(listener: (change: SceneDocStoreChange) => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	private nextSort(collection: SceneDocCollection): number {
		return (
			this.collections[collection].reduce(
				(max, doc) => Math.max(max, doc.sort),
				-1,
			) + 1
		);
	}

	async create<C extends SceneDocCollection>(
		collection: C,
		docs: readonly SceneDocCreateInput<C>[],
	): Promise<string[]> {
		this.createCalls.push({
			collection,
			docs: docs as unknown as readonly Record<string, unknown>[],
		});
		if (this.failNextCreate) {
			const error = this.failNextCreate;
			this.failNextCreate = null;
			throw error;
		}
		const created: SceneDoc[] = [];
		for (const raw of docs as unknown as readonly Record<string, unknown>[]) {
			const id = `id-${this.nextId++}`;
			let data = normalizeData(collection, raw);
			if (collection === "tokens") {
				const spawn = raw.spawn;
				if (
					spawn !== null &&
					typeof spawn === "object" &&
					"characterId" in spawn
				) {
					data = {
						...data,
						characterId: `instance-${this.nextId}`,
						linked: false,
					};
				} else if (typeof data.characterId === "string") {
					data = { ...data, linked: true };
				}
			}
			created.push({
				...data,
				id,
				sort:
					typeof raw.sort === "number" ? raw.sort : this.nextSort(collection),
				hidden: raw.hidden === true,
				createdBy: this.permissions.isGm ? "gm" : "u1",
			} as SceneDoc);
		}
		this.collections[collection] = [
			...this.collections[collection],
			...created,
		];
		if (created.length > 0) {
			this.emitChange({
				type: "docs",
				collection,
				added: created,
				updated: [],
				removedIds: [],
			});
		}
		return created.map((doc) => doc.id);
	}

	private applyPatch(
		collection: SceneDocCollection,
		patch: Record<string, unknown>,
	): { before: SceneDoc; after: SceneDoc } {
		const id = typeof patch.id === "string" ? patch.id : "";
		const list = this.collections[collection];
		const index = list.findIndex((doc) => doc.id === id);
		if (index < 0) {
			throw new Error(`missing ${collection}:${id}`);
		}
		const before = list[index]!;
		const data = normalizeData(collection, {
			...this.dataOf(before),
			...patch,
		});
		const after = {
			...before,
			...data,
			...(Object.hasOwn(patch, "hidden")
				? { hidden: patch.hidden === true }
				: {}),
			...(Object.hasOwn(patch, "sort") && typeof patch.sort === "number"
				? { sort: patch.sort }
				: {}),
		} as SceneDoc;
		const next = [...list];
		next[index] = after;
		this.collections[collection] = next;
		this.emitChange({
			type: "docs",
			collection,
			added: [],
			updated: [after],
			removedIds: [],
		});
		return { before, after };
	}

	private dataOf(doc: SceneDoc): Record<string, unknown> {
		const {
			id: _id,
			sort: _sort,
			hidden: _hidden,
			createdBy: _createdBy,
			...data
		} = doc as unknown as Record<string, unknown>;
		return data;
	}

	async update<C extends SceneDocCollection>(
		collection: C,
		patches: readonly SceneDocPatch<C>[],
	): Promise<void> {
		this.updateCalls.push({
			collection,
			patches: patches as unknown as readonly Record<string, unknown>[],
		});
		const gate = this.holdNextUpdate;
		if (gate) {
			this.holdNextUpdate = null;
			const entered = this.onUpdateEntered;
			if (entered) {
				this.onUpdateEntered = null;
				entered();
			}
			await gate;
		}
		if (this.failNextUpdate) {
			const error = this.failNextUpdate;
			this.failNextUpdate = null;
			throw error;
		}
		if (this.skipNextUpdate) {
			this.skipNextUpdate = false;
			return;
		}
		for (const patch of patches as unknown as readonly Record<
			string,
			unknown
		>[]) {
			this.applyPatch(collection, patch);
		}
		const afterUpdate = this.afterUpdate;
		if (afterUpdate) {
			this.afterUpdate = null;
			afterUpdate();
		}
	}

	mutateDirect(
		collection: SceneDocCollection,
		id: string,
		patch: Record<string, unknown>,
	): void {
		this.applyPatch(collection, { id, ...patch });
	}

	async remove(
		collection: SceneDocCollection,
		ids: readonly string[],
	): Promise<void> {
		this.removeCalls.push({ collection, ids: [...ids] });
		if (this.failNextRemove) {
			const error = this.failNextRemove;
			this.failNextRemove = null;
			throw error;
		}
		const removed: SceneDoc[] = [];
		const keep = this.collections[collection].filter((doc) => {
			if (ids.includes(doc.id)) {
				removed.push(doc);
				return false;
			}
			return true;
		});
		this.collections[collection] = keep;
		if (collection === "tokens") {
			for (const doc of removed) {
				const token = doc as SceneDoc<"tokens">;
				if (!token.linked && typeof token.characterId === "string") {
					this.deletedTokenInstances.push(token.characterId);
				}
			}
		}
		if (removed.length > 0) {
			this.emitChange({
				type: "docs",
				collection,
				added: [],
				updated: [],
				removedIds: removed.map((doc) => doc.id),
			});
		}
	}

	async toggleDoor(
		wallId: string,
		action: "toggle" | "lock" | "unlock" = "toggle",
	): Promise<void> {
		const wall = this.getDoc("walls", wallId);
		if (!wall) {
			return;
		}
		const ds =
			action === "lock"
				? "locked"
				: action === "unlock"
					? "closed"
					: wall.ds === "open"
						? "closed"
						: "open";
		this.applyPatch("walls", { id: wallId, ds });
		const afterToggleDoor = this.afterToggleDoor;
		if (afterToggleDoor) {
			this.afterToggleDoor = null;
			afterToggleDoor();
		}
	}

	dispose(): void {
		this.listeners.clear();
	}
}

function setup(options: { config?: MapConfig } = {}) {
	const source = new FakeSource(options.config ?? defaultMapConfig());
	const store = new LevelSceneDocStore(source);
	const history = getMapHistory(store);
	if (!history) {
		throw new Error("missing map history");
	}
	return { source, store, history };
}

function wallIds(store: LevelSceneDocStore): string[] {
	return store.getDocs("walls").map((wall) => wall.id);
}

describe("map local history", () => {
	test("undoes and redoes create, update and remove across map objects", async () => {
		const { store, history } = setup();
		const [wallId] = await store.create("walls", [
			{ c: [0, 0, 100, 0], levelId: "ground" },
		]);
		const [lightId] = await store.create("lights", [
			{ x: 10, y: 20, bright: 5, dim: 10, levelId: "ground" },
		]);
		await store.create("regions", [
			{
				levelId: "ground",
				shapes: [{ type: "rect", x: 1, y: 2, width: 3, height: 4 }],
			},
		]);
		await store.create("tiles", [
			{
				levelId: "ground",
				x: 1,
				y: 2,
				width: 3,
				height: 4,
				img: "asset-1",
			},
		]);
		await store.create("drawings", [
			{
				levelId: "ground",
				type: "freehand",
				points: [1, 2, 3, 4],
			},
		]);
		await store.create("ambientSounds", [
			{
				levelId: "ground",
				x: 1,
				y: 2,
				radius: 5,
				assetId: "audio-1",
			},
		]);
		await store.update("walls", [{ id: wallId!, c: [0, 0, 200, 0] }]);
		await store.remove("lights", [lightId!]);
		expect(history.getSnapshot().undoCount).toBe(8);

		for (let index = 0; index < 8; index += 1) {
			expect(await history.undo()).toEqual({ ok: true });
		}
		expect(store.getDocs("walls")).toEqual([]);
		expect(store.getDocs("lights")).toEqual([]);
		expect(store.getDocs("regions")).toEqual([]);
		expect(store.getDocs("tiles")).toEqual([]);
		expect(store.getDocs("drawings")).toEqual([]);
		expect(store.getDocs("ambientSounds")).toEqual([]);
		expect(history.getSnapshot().canUndo).toBe(false);
		expect(history.getSnapshot().redoCount).toBe(8);

		for (let index = 0; index < 8; index += 1) {
			expect(await history.redo()).toEqual({ ok: true });
		}
		expect(store.getDocs("walls")[0]?.c).toEqual([0, 0, 200, 0]);
		expect(store.getDocs("lights")).toHaveLength(0);
		expect(store.getDocs("regions")).toHaveLength(1);
		expect(store.getDocs("tiles")).toHaveLength(1);
		expect(store.getDocs("drawings")).toHaveLength(1);
		expect(store.getDocs("ambientSounds")).toHaveLength(1);
	});

	test("token movement and regular attributes undo and redo", async () => {
		const { store, history } = setup();
		const [id] = await store.create("tokens", [
			{ levelId: "ground", x: 0, y: 0, name: "地精" },
		]);
		await store.update("tokens", [{ id: id!, x: 100, y: 200 }]);
		await store.update("tokens", [{ id: id!, name: "大哥布林" }]);
		expect((await history.undo()).ok).toBe(true);
		expect(store.getDoc("tokens", id!)?.name).toBe("地精");
		expect(store.getDoc("tokens", id!)?.x).toBe(100);
		expect((await history.undo()).ok).toBe(true);
		expect(store.getDoc("tokens", id!)?.x).toBe(0);
		expect((await history.redo()).ok).toBe(true);
		expect(store.getDoc("tokens", id!)?.x).toBe(100);
		expect((await history.redo()).ok).toBe(true);
		expect(store.getDoc("tokens", id!)?.name).toBe("大哥布林");
	});

	test("multi-segment token move keeps movePath transient and replays reversed", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("tokens", [
			{ levelId: "ground", x: 500, y: 500, name: "棋子" },
		]);
		await store.update("tokens", [
			{
				id: id!,
				x: 800,
				y: 500,
				movePath: [
					{ x: 500, y: 300 },
					{ x: 800, y: 300 },
				],
			},
		]);
		expect(history.getSnapshot().canUndo).toBe(true);
		expect(store.getDoc("tokens", id!)).toMatchObject({ x: 800, y: 500 });
		expect(Object.hasOwn(store.getDoc("tokens", id!)!, "movePath")).toBe(false);
		expect(source.updateCalls.at(-1)?.patches[0]).toEqual({
			id: id!,
			x: 800,
			y: 500,
			movePath: [
				{ x: 500, y: 300 },
				{ x: 800, y: 300 },
			],
		});

		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", id!)).toMatchObject({ x: 500, y: 500 });
		expect(Object.hasOwn(store.getDoc("tokens", id!)!, "movePath")).toBe(false);
		expect(source.updateCalls.at(-1)?.patches[0]).toEqual({
			id: id!,
			x: 500,
			y: 500,
			movePath: [
				{ x: 800, y: 300 },
				{ x: 500, y: 300 },
			],
		});

		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", id!)).toMatchObject({ x: 800, y: 500 });
		expect(source.updateCalls.at(-1)?.patches[0]).toEqual({
			id: id!,
			x: 800,
			y: 500,
			movePath: [
				{ x: 500, y: 300 },
				{ x: 800, y: 300 },
			],
		});
	});

	test("closed-loop token move with unchanged final fields adds no history", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("tokens", [
			{ levelId: "ground", x: 500, y: 500 },
		]);
		await store.update("tokens", [{ id: id!, x: 800, y: 500 }]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(history.getSnapshot().undoCount).toBe(1);
		expect(history.getSnapshot().redoCount).toBe(1);
		const updatesBefore = source.updateCalls.length;
		await store.update("tokens", [
			{
				id: id!,
				x: 500,
				y: 500,
				movePath: [
					{ x: 500, y: 300 },
					{ x: 800, y: 300 },
				],
			},
		]);
		expect(source.updateCalls.length).toBe(updatesBefore + 1);
		expect(history.getSnapshot().undoCount).toBe(1);
		expect(history.getSnapshot().redoCount).toBe(1);
		expect(history.getSnapshot().canRedo).toBe(true);
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", id!)).toMatchObject({ x: 800, y: 500 });
	});

	test("multi-segment move writeback position mismatch keeps conflict protection", async () => {
		const recorded = setup();
		const [recordedId] = await recorded.store.create("tokens", [
			{ levelId: "ground", x: 500, y: 500 },
		]);
		recorded.source.afterUpdate = () =>
			recorded.source.mutateDirect("tokens", recordedId!, {
				x: 900,
				y: 900,
			});
		await recorded.store.update("tokens", [
			{
				id: recordedId!,
				x: 800,
				y: 500,
				movePath: [
					{ x: 500, y: 300 },
					{ x: 800, y: 300 },
				],
			},
		]);
		expect(recorded.store.getDoc("tokens", recordedId!)).toMatchObject({
			x: 900,
			y: 900,
		});
		expect(recorded.history.getSnapshot().canUndo).toBe(false);
		expect(recorded.history.getSnapshot().canRedo).toBe(false);

		const replayed = setup();
		const [replayedId] = await replayed.store.create("tokens", [
			{ levelId: "ground", x: 500, y: 500 },
		]);
		await replayed.store.update("tokens", [
			{
				id: replayedId!,
				x: 800,
				y: 500,
				movePath: [
					{ x: 500, y: 300 },
					{ x: 800, y: 300 },
				],
			},
		]);
		replayed.source.afterUpdate = () =>
			replayed.source.mutateDirect("tokens", replayedId!, {
				x: 900,
				y: 900,
			});
		expect(await replayed.history.undo()).toEqual({
			ok: false,
			reason: "conflict",
		});
		expect(replayed.store.getDoc("tokens", replayedId!)).toMatchObject({
			x: 900,
			y: 900,
		});
		expect(replayed.history.getSnapshot().canUndo).toBe(true);
		expect(replayed.history.getSnapshot().canRedo).toBe(false);
	});

	test("batch edits undo as a unit and new edits clear redo", async () => {
		const { store, history } = setup();
		const [a, b] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
			{ levelId: "ground", c: [10, 0, 10, 10] },
		]);
		await store.update("walls", [
			{ id: a!, move: "none" },
			{ id: b!, door: "door" },
		]);
		await history.undo();
		expect(store.getDoc("walls", a!)?.move).toBe("normal");
		expect(store.getDoc("walls", b!)?.door).toBe("none");
		expect(history.getSnapshot().canRedo).toBe(true);
		await store.update("walls", [{ id: a!, sight: "limited" }]);
		expect(history.getSnapshot().canRedo).toBe(false);
		await history.undo();
		expect(store.getDoc("walls", a!)?.sight).toBe("normal");
		expect(store.getDoc("walls", a!)?.move).toBe("normal");
		expect(store.getDoc("walls", b!)?.door).toBe("none");
	});

	test("recreates deleted documents with new ids and remaps later history", async () => {
		const { source, store, history } = setup();
		const [wallId] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await store.update("walls", [{ id: wallId!, c: [0, 0, 30, 0] }]);
		await store.remove("walls", [wallId!]);
		expect(source.getDocs("walls")).toHaveLength(0);

		expect(await history.undo()).toEqual({ ok: true });
		const recreated = store.getDocs("walls")[0]!;
		expect(recreated.id).not.toBe(wallId);
		expect(recreated.c).toEqual([0, 0, 30, 0]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("walls", recreated.id)?.c).toEqual([0, 0, 10, 0]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDocs("walls")).toHaveLength(0);

		expect(await history.redo()).toEqual({ ok: true });
		const second = store.getDocs("walls")[0]!;
		expect(second.id).not.toBe(wallId);
		expect(second.id).not.toBe(recreated.id);
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("walls", second.id)?.c).toEqual([0, 0, 30, 0]);
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDocs("walls")).toHaveLength(0);
	});

	test("history is capped at the maximum number of entries", async () => {
		const { store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 1, 0] },
		]);
		for (let index = 1; index <= MAX_MAP_HISTORY_ENTRIES + 2; index += 1) {
			await store.update("walls", [{ id: id!, c: [0, 0, index + 1, 0] }]);
		}
		expect(history.getSnapshot().undoCount).toBe(MAX_MAP_HISTORY_ENTRIES);
		for (let index = 0; index < MAX_MAP_HISTORY_ENTRIES; index += 1) {
			expect((await history.undo()).ok).toBe(true);
		}
		expect(history.getSnapshot().canUndo).toBe(false);
		expect(store.getDocs("walls")).toHaveLength(1);
		expect(store.getDocs("walls")[0]?.c).toEqual([0, 0, 3, 0]);
	});

	test("async failures never move entries between stacks", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await store.update("walls", [{ id: id!, c: [0, 0, 20, 0] }]);

		await history.undo();
		expect(history.getSnapshot().canUndo).toBe(true);
		expect(history.getSnapshot().canRedo).toBe(true);
		source.failNextUpdate = new Error("network down");
		await expect(
			store.update("walls", [{ id: id!, c: [0, 0, 999, 0] }]),
		).rejects.toThrow("network down");
		expect(history.getSnapshot().canUndo).toBe(true);
		expect(history.getSnapshot().canRedo).toBe(true);

		source.failNextUpdate = new Error("command rejected");
		expect(await history.redo()).toMatchObject({
			ok: false,
			reason: "failed",
		});
		expect(history.getSnapshot().canUndo).toBe(true);
		expect(history.getSnapshot().canRedo).toBe(true);
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("walls", id!)?.c).toEqual([0, 0, 20, 0]);
	});

	test("conflicting concurrent snapshots block undo and redo without overwriting", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await store.update("walls", [{ id: id!, c: [0, 0, 20, 0] }]);
		source.mutateDirect("walls", id!, { c: [0, 0, 55, 0] });
		const updatesBefore = source.updateCalls.length;
		expect(await history.undo()).toEqual({
			ok: false,
			reason: "conflict",
		});
		expect(source.updateCalls.length).toBe(updatesBefore);
		expect(store.getDoc("walls", id!)?.c).toEqual([0, 0, 55, 0]);
		expect(history.getSnapshot().canUndo).toBe(true);

		const second = setup();
		const [otherId] = await second.store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await second.store.update("walls", [{ id: otherId!, c: [0, 0, 20, 0] }]);
		expect(await second.history.undo()).toEqual({ ok: true });
		second.source.mutateDirect("walls", otherId!, {
			c: [0, 0, 99, 0],
		});
		const updatesBeforeRedo = second.source.updateCalls.length;
		expect(await second.history.redo()).toEqual({
			ok: false,
			reason: "conflict",
		});
		expect(second.source.updateCalls.length).toBe(updatesBeforeRedo);
		expect(second.store.getDoc("walls", otherId!)?.c).toEqual([0, 0, 99, 0]);

		const third = setup();
		const [createdId] = await third.store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		third.source.mutateDirect("walls", createdId!, {
			c: [0, 0, 77, 0],
		});
		const removesBeforeUndo = third.source.removeCalls.length;
		expect(await third.history.undo()).toEqual({
			ok: false,
			reason: "conflict",
		});
		expect(third.source.removeCalls.length).toBe(removesBeforeUndo);
		expect(third.store.getDocs("walls")).toHaveLength(1);
	});

	test("token documents with character side effects are irreversible boundaries", async () => {
		const { source, store, history } = setup();
		await store.create("walls", [{ levelId: "ground", c: [0, 0, 10, 0] }]);
		const [spawnedId] = await store.create("tokens", [
			{
				levelId: "ground",
				x: 0,
				y: 0,
				spawn: { characterId: "npc-1" },
			},
		]);
		expect(spawnedId).toBeTruthy();
		expect(history.getSnapshot().undoCount).toBe(1);
		await store.update("tokens", [{ id: spawnedId!, x: 30 }]);
		expect(history.getSnapshot().undoCount).toBe(2);

		const [plainId] = await store.create("tokens", [
			{ levelId: "ground", x: 1, y: 1, name: "普通棋子" },
		]);
		await store.update("tokens", [{ id: plainId!, x: 50 }]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", plainId!)?.x).toBe(1);
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", plainId!)?.x).toBe(50);
		await store.remove("tokens", [plainId!]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(
			store.getDocs("tokens").some((token) => token.name === "普通棋子"),
		).toBe(true);
		expect(await history.undo()).toEqual({ ok: true });
		expect(
			store.getDocs("tokens").find((token) => token.name === "普通棋子")?.x,
		).toBe(1);
		expect(await history.undo()).toEqual({ ok: true });
		expect(
			store.getDocs("tokens").some((token) => token.name === "普通棋子"),
		).toBe(false);
		expect(history.getSnapshot().canRedo).toBe(true);

		const undoBefore = history.getSnapshot().undoCount;
		await store.remove("tokens", [spawnedId!]);
		expect(source.deletedTokenInstances).toHaveLength(1);
		expect(history.getSnapshot().canRedo).toBe(false);
		expect(history.getSnapshot().undoCount).toBe(undoBefore - 1);
		const createsBefore = source.createCalls.length;
		for (let index = 0; index < undoBefore; index += 1) {
			const result = await history.undo();
			if (!result.ok) {
				break;
			}
		}
		expect(source.createCalls.length).toBe(createsBefore);
		expect(source.getDocs("tokens").some((doc) => doc.id === spawnedId)).toBe(
			false,
		);

		const boundary = setup();
		await boundary.store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await boundary.history.undo();
		expect(boundary.history.getSnapshot().canRedo).toBe(true);
		await boundary.store.create("tokens", [
			{
				levelId: "ground",
				x: 0,
				y: 0,
				spawn: { characterId: "npc-9" },
			},
		]);
		expect(boundary.history.getSnapshot().canRedo).toBe(false);
		expect(boundary.history.getSnapshot().canUndo).toBe(false);

		const second = setup();
		await second.store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		const [tokenId] = await second.store.create("tokens", [
			{ levelId: "ground", x: 0, y: 0, name: "可关联棋子" },
		]);
		await second.store.update("tokens", [{ id: tokenId!, x: 10 }]);
		await second.history.undo();
		expect(second.history.getSnapshot().canRedo).toBe(true);
		await second.store.update("tokens", [
			{ id: tokenId!, characterId: "npc-2" },
		]);
		expect(second.history.getSnapshot().canRedo).toBe(false);
		expect(second.history.getSnapshot().undoCount).toBe(1);
		expect(await second.history.undo()).toEqual({ ok: true });
		expect(second.store.getDocs("walls")).toHaveLength(0);
	});

	test("floor changes, scene resets and access changes clear history", async () => {
		const { source, store, history } = setup({ config: configured });
		await store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		expect(history.getSnapshot().canUndo).toBe(true);
		store.setLevelId("upper");
		expect(history.getSnapshot().canUndo).toBe(false);
		await store.create("walls", [{ levelId: "upper", c: [0, 0, 10, 0] }]);
		expect(history.getSnapshot().canUndo).toBe(true);
		store.setLevelId(null);
		expect(history.getSnapshot().canUndo).toBe(false);

		await store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		expect(history.getSnapshot().canUndo).toBe(true);
		source.emitChange({ type: "reset" });
		expect(history.getSnapshot().canUndo).toBe(false);

		await store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		expect(history.getSnapshot().canUndo).toBe(true);
		source.emitChange({ type: "access" });
		expect(history.getSnapshot().canUndo).toBe(true);
		source.setPermissions(PLAYER);
		source.emitChange({ type: "access" });
		expect(history.getSnapshot().canUndo).toBe(false);
		expect(await history.undo()).toEqual({
			ok: false,
			reason: "permission",
		});

		const revoked = setup();
		await revoked.store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		revoked.source.setPermissions(PLAYER);
		expect(await revoked.history.undo()).toEqual({
			ok: false,
			reason: "permission",
		});
		expect(revoked.history.getSnapshot().canUndo).toBe(false);
	});

	test("players never record local history", async () => {
		const { source, store, history } = setup();
		source.setPermissions(PLAYER);
		await source.create("tokens", [
			{ levelId: null, x: 0, y: 0, characterId: "c1" },
		]);
		const ids = source.getDocs("tokens").map((doc) => doc.id);
		await store.update("tokens", [{ id: ids[0]!, x: 10 }]);
		expect(history.getSnapshot().undoCount).toBe(0);
		expect(history.getSnapshot().canUndo).toBe(false);
	});

	test("queued mutations and undo become stale across scene, floor and dispose", async () => {
		const scene = setup({ config: configured });
		const [sceneWall] = await scene.store.create("walls", [
			{ levelId: null, c: [0, 0, 10, 0] },
		]);
		const sceneGate = Promise.withResolvers<void>();
		const sceneEntered = Promise.withResolvers<void>();
		scene.source.holdNextUpdate = sceneGate.promise;
		scene.source.onUpdateEntered = () => sceneEntered.resolve();
		const sceneBlocked = scene.store.update("walls", [
			{ id: sceneWall!, c: [0, 0, 20, 0] },
		]);
		await sceneEntered.promise;
		const sceneCreatesBefore = scene.source.createCalls.length;
		const sceneUpdatesBefore = scene.source.updateCalls.length;
		const sceneCreate = scene.store.create("walls", [
			{ levelId: null, c: [1, 1, 2, 2] },
		]);
		const sceneUpdate = scene.store.update("walls", [
			{ id: sceneWall!, c: [9, 9, 9, 9] },
		]);
		const sceneRemove = scene.store.remove("walls", [sceneWall!]);
		const sceneDoor = scene.store.toggleDoor(sceneWall!, "toggle");
		const sceneSettled = Promise.allSettled([
			sceneCreate,
			sceneUpdate,
			sceneRemove,
			sceneDoor,
		]);
		const sceneUndo = scene.history.undo();
		scene.source.emitChange({ type: "reset" });
		sceneGate.resolve();
		await sceneBlocked;
		const sceneResults = await sceneSettled;
		expect(sceneResults.every((result) => result.status === "rejected")).toBe(
			true,
		);
		expect(await sceneUndo).toEqual({ ok: false, reason: "stale" });
		expect(scene.source.createCalls.length).toBe(sceneCreatesBefore);
		expect(scene.source.updateCalls.length).toBe(sceneUpdatesBefore);
		expect(scene.source.removeCalls).toHaveLength(0);
		expect(scene.source.getDocs("walls")[0]?.ds).toBe("closed");

		const floor = setup({ config: configured });
		const [floorWall] = await floor.store.create("walls", [
			{ levelId: null, c: [0, 0, 10, 0] },
		]);
		const floorGate = Promise.withResolvers<void>();
		const floorEntered = Promise.withResolvers<void>();
		floor.source.holdNextUpdate = floorGate.promise;
		floor.source.onUpdateEntered = () => floorEntered.resolve();
		const floorBlocked = floor.store.update("walls", [
			{ id: floorWall!, c: [0, 0, 20, 0] },
		]);
		await floorEntered.promise;
		const floorCreatesBefore = floor.source.createCalls.length;
		const floorCreate = floor.store.create("walls", [
			{ levelId: null, c: [1, 1, 2, 2] },
		]);
		const floorCreateSettled = Promise.allSettled([floorCreate]);
		floor.store.setLevelId("upper");
		floorGate.resolve();
		await floorBlocked;
		const [floorCreateResult] = await floorCreateSettled;
		expect(floorCreateResult?.status).toBe("rejected");
		expect(floor.source.createCalls.length).toBe(floorCreatesBefore);

		const permission = setup();
		const [permissionWall] = await permission.store.create("walls", [
			{ levelId: null, c: [0, 0, 10, 0] },
		]);
		const permissionGate = Promise.withResolvers<void>();
		const permissionEntered = Promise.withResolvers<void>();
		permission.source.holdNextUpdate = permissionGate.promise;
		permission.source.onUpdateEntered = () => permissionEntered.resolve();
		const permissionBlocked = permission.store.update("walls", [
			{ id: permissionWall!, c: [0, 0, 20, 0] },
		]);
		await permissionEntered.promise;
		const permissionCreatesBefore = permission.source.createCalls.length;
		const permissionCreate = permission.store.create("walls", [
			{ levelId: null, c: [1, 1, 2, 2] },
		]);
		const permissionSettled = Promise.allSettled([permissionCreate]);
		permission.source.setPermissions(PLAYER);
		permission.source.emitChange({ type: "access" });
		permissionGate.resolve();
		await permissionBlocked;
		const [permissionResult] = await permissionSettled;
		expect(permissionResult?.status).toBe("rejected");
		expect(permission.source.createCalls.length).toBe(permissionCreatesBefore);

		const disposed = setup();
		const [disposedWall] = await disposed.store.create("walls", [
			{ levelId: null, c: [0, 0, 10, 0] },
		]);
		const disposeGate = Promise.withResolvers<void>();
		const disposeEntered = Promise.withResolvers<void>();
		disposed.source.holdNextUpdate = disposeGate.promise;
		disposed.source.onUpdateEntered = () => disposeEntered.resolve();
		const disposeBlocked = disposed.store.update("walls", [
			{ id: disposedWall!, c: [0, 0, 20, 0] },
		]);
		await disposeEntered.promise;
		const disposeCreatesBefore = disposed.source.createCalls.length;
		const disposeCreate = disposed.store.create("walls", [
			{ levelId: null, c: [1, 1, 2, 2] },
		]);
		const disposeCreateSettled = Promise.allSettled([disposeCreate]);
		disposed.store.dispose();
		disposeGate.resolve();
		await disposeBlocked;
		const [disposeCreateResult] = await disposeCreateSettled;
		expect(disposeCreateResult?.status).toBe("rejected");
		expect(disposed.source.createCalls.length).toBe(disposeCreatesBefore);
	});

	test("non-GM operations bypass the history queue", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		source.holdNextUpdate = gate.promise;
		source.onUpdateEntered = () => entered.resolve();
		const blocked = store.update("walls", [{ id: id!, c: [0, 0, 20, 0] }]);
		await entered.promise;
		const updatesBefore = source.updateCalls.length;
		source.setPermissions(PLAYER);
		const playerUpdate = store.update("walls", [{ id: id!, c: [0, 0, 30, 0] }]);
		expect(source.updateCalls.length).toBe(updatesBefore + 1);
		expect(history.getSnapshot().undoCount).toBe(1);
		gate.resolve();
		await blocked;
		await playerUpdate;
	});

	test("update history records only patched fields across concurrent changes", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("tokens", [
			{ levelId: "ground", x: 0, y: 0, name: "原名" },
		]);
		source.afterUpdate = () =>
			source.mutateDirect("tokens", id!, { name: "并发改名" });
		await store.update("tokens", [{ id: id!, x: 10 }]);
		source.afterUpdate = null;
		expect(store.getDoc("tokens", id!)?.name).toBe("并发改名");
		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", id!)?.x).toBe(0);
		expect(store.getDoc("tokens", id!)?.name).toBe("并发改名");
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("tokens", id!)?.x).toBe(10);
		expect(store.getDoc("tokens", id!)?.name).toBe("并发改名");
	});

	test("update writeback mismatch is not recorded and clears redo", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0] },
		]);
		await store.update("walls", [{ id: id!, c: [0, 0, 20, 0] }]);
		expect(await history.undo()).toEqual({ ok: true });
		expect(history.getSnapshot().canRedo).toBe(true);
		source.skipNextUpdate = true;
		await store.update("walls", [{ id: id!, c: [0, 0, 30, 0] }]);
		expect(store.getDoc("walls", id!)?.c).toEqual([0, 0, 10, 0]);
		expect(history.getSnapshot().canRedo).toBe(false);
		expect(history.getSnapshot().canUndo).toBe(false);
	});

	test("door history restores only door state", async () => {
		const { source, store, history } = setup();
		const [id] = await store.create("walls", [
			{ levelId: "ground", c: [0, 0, 10, 0], door: "door" },
		]);
		source.afterToggleDoor = () =>
			source.mutateDirect("walls", id!, {
				move: "none",
				sight: "limited",
			});
		await store.toggleDoor(id!, "toggle");
		source.afterToggleDoor = null;
		expect(store.getDoc("walls", id!)).toMatchObject({
			ds: "open",
			move: "none",
			sight: "limited",
		});
		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("walls", id!)).toMatchObject({
			ds: "closed",
			move: "none",
			sight: "limited",
		});
		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("walls", id!)).toMatchObject({
			ds: "open",
			move: "none",
			sight: "limited",
		});
	});
});

describe("map history shortcuts", () => {
	function keyEvent(init: KeyboardEventInit): KeyboardEvent {
		return new KeyboardEvent("keydown", {
			key: "z",
			bubbles: true,
			cancelable: true,
			...init,
		});
	}

	const base = {
		isGm: true,
		canvasFocused: true,
		editable: false,
		draftActive: false,
		busy: false,
		canUndo: true,
		canRedo: true,
	};

	test("parses Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y", () => {
		expect(parseMapHistoryShortcut(keyEvent({ ctrlKey: true }))).toBe("undo");
		expect(parseMapHistoryShortcut(keyEvent({ metaKey: true }))).toBe("undo");
		expect(
			parseMapHistoryShortcut(keyEvent({ ctrlKey: true, shiftKey: true })),
		).toBe("redo");
		expect(
			parseMapHistoryShortcut(
				keyEvent({ metaKey: true, shiftKey: true, key: "Z" }),
			),
		).toBe("redo");
		expect(parseMapHistoryShortcut(keyEvent({ ctrlKey: true, key: "y" }))).toBe(
			"redo",
		);
		expect(parseMapHistoryShortcut(keyEvent({ metaKey: true, key: "Y" }))).toBe(
			"redo",
		);
		expect(
			parseMapHistoryShortcut(keyEvent({ ctrlKey: true, altKey: true })),
		).toBeNull();
		expect(parseMapHistoryShortcut(keyEvent({ shiftKey: true }))).toBeNull();
		expect(
			parseMapHistoryShortcut(
				keyEvent({ ctrlKey: true, shiftKey: true, key: "y" }),
			),
		).toBeNull();
		expect(
			parseMapHistoryShortcut(keyEvent({ ctrlKey: true, repeat: true })),
		).toBeNull();
	});

	test("requires canvas focus and availability, and avoids inputs and tool drafts", () => {
		const undo = keyEvent({ ctrlKey: true });
		expect(resolveMapHistoryShortcut(undo, base)).toBe("undo");
		expect(
			resolveMapHistoryShortcut(undo, { ...base, canvasFocused: false }),
		).toBeNull();
		expect(
			resolveMapHistoryShortcut(undo, { ...base, editable: true }),
		).toBeNull();
		expect(
			resolveMapHistoryShortcut(undo, { ...base, draftActive: true }),
		).toBeNull();
		expect(resolveMapHistoryShortcut(undo, { ...base, busy: true })).toBeNull();
		expect(
			resolveMapHistoryShortcut(undo, { ...base, isGm: false }),
		).toBeNull();
		expect(
			resolveMapHistoryShortcut(undo, { ...base, canUndo: false }),
		).toBeNull();
		expect(
			resolveMapHistoryShortcut(keyEvent({ ctrlKey: true, shiftKey: true }), {
				...base,
				canRedo: false,
			}),
		).toBeNull();
		expect(
			resolveMapHistoryShortcut(
				keyEvent({ ctrlKey: true, repeat: true }),
				base,
			),
		).toBeNull();
	});
});

describe("module editor REST integration", () => {
	test("MapCanvas wrapper records REST edits and replays undo/redo", async () => {
		const requests: Array<{
			path: string;
			method: string;
			body: Record<string, unknown> | null;
		}> = [];
		const docs: Record<SceneDocCollection, SceneDoc[]> = EMPTY_COLLECTIONS();
		let nextId = 1;
		const request = async (
			path: string,
			init?: RequestInit,
		): Promise<unknown> => {
			const method = init?.method ?? "GET";
			const body = init?.body
				? (JSON.parse(String(init.body)) as Record<string, unknown>)
				: null;
			requests.push({ path, method, body });
			const collection = path.split("/").at(-1) as SceneDocCollection;
			if (method === "POST") {
				const inputs = (body?.docs ?? []) as Array<Record<string, unknown>>;
				const created = inputs.map((raw) => ({
					...normalizeData(collection, raw),
					id: `module-${nextId++}`,
					sort:
						typeof raw.sort === "number" ? raw.sort : docs[collection].length,
					hidden: raw.hidden === true,
					createdBy: "gm",
				})) as SceneDoc[];
				docs[collection] = [...docs[collection], ...created];
				return { docs: created };
			}
			if (method === "PATCH") {
				const patches = (body?.docs ?? []) as Array<Record<string, unknown>>;
				const updated = patches.map((patch) => {
					const list = docs[collection];
					const index = list.findIndex((doc) => doc.id === patch.id);
					const before = list[index]!;
					const {
						id: _id,
						sort: _sort,
						hidden: _hidden,
						createdBy: _createdBy,
						...data
					} = before as unknown as Record<string, unknown>;
					const after = {
						...before,
						...normalizeData(collection, {
							...data,
							...patch,
						}),
						...(Object.hasOwn(patch, "hidden")
							? { hidden: patch.hidden === true }
							: {}),
					} as SceneDoc;
					const next = [...list];
					next[index] = after;
					docs[collection] = next;
					return after;
				});
				return { docs: updated };
			}
			if (method === "DELETE") {
				const ids = ((body?.docs ?? []) as Array<{ id: string }>).map(
					(item) => item.id,
				);
				docs[collection] = docs[collection].filter(
					(doc) => !ids.includes(doc.id),
				);
				return { ids };
			}
			return { docs };
		};
		const moduleStore = new ModuleSceneDocStore({
			sceneId: "scene-1",
			name: "模组地图",
			config: defaultMapConfig(),
			request: request as never,
		});
		const store = new LevelSceneDocStore(moduleStore);
		const history = getMapHistory(store) as MapHistory;
		const [id] = await store.create("walls", [
			{ levelId: null, c: [0, 0, 100, 0] },
		]);
		await store.update("walls", [{ id: id!, c: [0, 0, 200, 0] }]);

		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDoc("walls", id!)?.c).toEqual([0, 0, 100, 0]);
		expect(requests.at(-1)?.method).toBe("PATCH");

		expect(await history.undo()).toEqual({ ok: true });
		expect(store.getDocs("walls")).toHaveLength(0);
		expect(requests.at(-1)?.method).toBe("DELETE");

		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDocs("walls")).toHaveLength(1);
		const newId = store.getDocs("walls")[0]!.id;
		expect(newId).not.toBe(id);
		expect(requests.at(-1)?.method).toBe("POST");

		expect(await history.redo()).toEqual({ ok: true });
		expect(store.getDoc("walls", newId)?.c).toEqual([0, 0, 200, 0]);
		expect(requests.at(-1)?.method).toBe("PATCH");
	});
});
