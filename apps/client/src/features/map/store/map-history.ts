import type { MapPoint, SceneDoc, SceneDocCollection } from "@cogm/shared";
import type { SceneDocPermissions, SceneDocStore } from "./scene-doc-store";

export const MAX_MAP_HISTORY_ENTRIES = 100;

export type MapHistoryActionKind = "create" | "update" | "remove";

export interface MapHistoryActionSummary {
	kind: MapHistoryActionKind;
	collection: SceneDocCollection;
	count: number;
}

export interface MapHistorySnapshot {
	canUndo: boolean;
	canRedo: boolean;
	busy: boolean;
	undoCount: number;
	redoCount: number;
	undo: MapHistoryActionSummary | null;
	redo: MapHistoryActionSummary | null;
}

export const EMPTY_MAP_HISTORY_SNAPSHOT: MapHistorySnapshot = {
	canUndo: false,
	canRedo: false,
	busy: false,
	undoCount: 0,
	redoCount: 0,
	undo: null,
	redo: null,
};

export type MapHistoryFailureReason =
	| "empty"
	| "busy"
	| "permission"
	| "conflict"
	| "stale"
	| "failed";

export type MapHistoryResult =
	| { ok: true }
	| {
			ok: false;
			reason: MapHistoryFailureReason;
			error?: unknown;
	  };

export interface MapHistoryDeps {
	getPermissions(): SceneDocPermissions;
	getDocs(collection: SceneDocCollection): readonly SceneDoc[];
	create(
		collection: SceneDocCollection,
		docs: readonly Record<string, unknown>[],
	): Promise<string[]>;
	update(
		collection: SceneDocCollection,
		patches: readonly Record<string, unknown>[],
	): Promise<void>;
	remove(collection: SceneDocCollection, ids: readonly string[]): Promise<void>;
}

interface UpdateChange {
	id: string;
	before: SceneDoc;
	after: SceneDoc;
	fields: readonly string[];
	movePath?: readonly MapPoint[];
}

type HistoryEntry =
	| {
			kind: "create";
			collection: SceneDocCollection;
			docs: SceneDoc[];
	  }
	| {
			kind: "remove";
			collection: SceneDocCollection;
			docs: SceneDoc[];
	  }
	| {
			kind: "update";
			collection: SceneDocCollection;
			changes: UpdateChange[];
	  };

class HistoryConflictError extends Error {}

class HistoryPermissionError extends Error {}

class HistoryStaleError extends Error {
	constructor() {
		super("Map history is stale");
	}
}

function recordOf(doc: SceneDoc): Record<string, unknown> {
	return doc as unknown as Record<string, unknown>;
}

function clone<T>(value: T): T {
	if (typeof structuredClone === "function") {
		return structuredClone(value);
	}
	return JSON.parse(JSON.stringify(value)) as T;
}

export function mapHistoryDeepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) {
		return true;
	}
	if (Array.isArray(a) || Array.isArray(b)) {
		return (
			Array.isArray(a) &&
			Array.isArray(b) &&
			a.length === b.length &&
			a.every((item, index) => mapHistoryDeepEqual(item, b[index]))
		);
	}
	if (
		a !== null &&
		b !== null &&
		typeof a === "object" &&
		typeof b === "object"
	) {
		const left = a as Record<string, unknown>;
		const right = b as Record<string, unknown>;
		const leftKeys = Object.keys(left);
		if (leftKeys.length !== Object.keys(right).length) {
			return false;
		}
		return leftKeys.every(
			(key) =>
				Object.hasOwn(right, key) && mapHistoryDeepEqual(left[key], right[key]),
		);
	}
	return false;
}

const PATCH_METADATA_KEYS: Record<string, true> = {
	id: true,
	createdBy: true,
	spawn: true,
	createdAt: true,
	updatedAt: true,
	movePath: true,
};

function sameDocContent(current: SceneDoc, expected: SceneDoc): boolean {
	const currentRecord = recordOf(current);
	const expectedRecord = recordOf(expected);
	const currentKeys = Object.keys(currentRecord).filter(
		(key) => key !== "id" && key !== "createdBy",
	);
	const expectedKeys = Object.keys(expectedRecord).filter(
		(key) => key !== "id" && key !== "createdBy",
	);
	const keys = new Set([...currentKeys, ...expectedKeys]);
	for (const key of keys) {
		if (!mapHistoryDeepEqual(currentRecord[key], expectedRecord[key])) {
			return false;
		}
	}
	return true;
}

function summaryOf(entry: HistoryEntry): MapHistoryActionSummary {
	return {
		kind: entry.kind,
		collection: entry.collection,
		count: entry.kind === "update" ? entry.changes.length : entry.docs.length,
	};
}

function entryTouchesIds(
	entry: HistoryEntry,
	collection: SceneDocCollection,
	ids: ReadonlySet<string>,
): boolean {
	if (entry.collection !== collection) {
		return false;
	}
	if (entry.kind === "update") {
		return entry.changes.some((change) => ids.has(change.id));
	}
	return entry.docs.some((doc) => ids.has(doc.id));
}

function isCharacterToken(doc: SceneDoc): boolean {
	const record = recordOf(doc);
	return record.linked === true || typeof record.characterId === "string";
}

export class MapHistory {
	private readonly listeners = new Set<() => void>();
	private undoStack: HistoryEntry[] = [];
	private redoStack: HistoryEntry[] = [];
	private snapshot: MapHistorySnapshot = EMPTY_MAP_HISTORY_SNAPSHOT;
	private busy = false;
	private epoch = 0;
	private disposed = false;
	private queue: Promise<void> = Promise.resolve();

	constructor(private readonly deps: MapHistoryDeps) {}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	getSnapshot(): MapHistorySnapshot {
		return this.snapshot;
	}

	invalidate(): void {
		this.epoch += 1;
		this.undoStack = [];
		this.redoStack = [];
		if (!this.disposed) {
			this.publish();
		}
	}

	dispose(): void {
		this.disposed = true;
		this.epoch += 1;
		this.undoStack = [];
		this.redoStack = [];
		this.listeners.clear();
	}

	private publish(): void {
		const undo = this.undoStack[this.undoStack.length - 1];
		const redo = this.redoStack[this.redoStack.length - 1];
		this.snapshot = {
			canUndo: !this.busy && this.undoStack.length > 0,
			canRedo: !this.busy && this.redoStack.length > 0,
			busy: this.busy,
			undoCount: this.undoStack.length,
			redoCount: this.redoStack.length,
			undo: undo ? summaryOf(undo) : null,
			redo: redo ? summaryOf(redo) : null,
		};
		for (const listener of [...this.listeners]) {
			listener();
		}
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(() => task());
		this.queue = run.then(
			() => undefined,
			() => undefined,
		);
		return run;
	}

	private docsByIds(
		collection: SceneDocCollection,
		ids: readonly string[],
	): Map<string, SceneDoc> {
		const wanted = new Set(ids);
		const found = new Map<string, SceneDoc>();
		if (wanted.size === 0) {
			return found;
		}
		for (const doc of this.deps.getDocs(collection)) {
			if (wanted.has(doc.id) && !found.has(doc.id)) {
				found.set(doc.id, clone(doc));
			}
		}
		return found;
	}

	private assertActive(epoch: number): void {
		if (
			this.disposed ||
			epoch !== this.epoch ||
			!this.deps.getPermissions().isGm
		) {
			throw new HistoryStaleError();
		}
	}

	private findDoc(
		collection: SceneDocCollection,
		id: string,
	): SceneDoc | undefined {
		const doc = this.deps
			.getDocs(collection)
			.find((candidate) => candidate.id === id);
		return doc ? clone(doc) : undefined;
	}

	private pushEntry(entry: HistoryEntry): void {
		this.redoStack = [];
		this.undoStack.push(entry);
		if (this.undoStack.length > MAX_MAP_HISTORY_ENTRIES) {
			this.undoStack.splice(0, this.undoStack.length - MAX_MAP_HISTORY_ENTRIES);
		}
		this.publish();
	}

	private recordIrreversible(
		collection: SceneDocCollection,
		ids: readonly string[],
	): void {
		this.redoStack = [];
		if (ids.length > 0) {
			const set = new Set(ids);
			this.undoStack = this.undoStack.filter(
				(entry) => !entryTouchesIds(entry, collection, set),
			);
		}
		this.publish();
	}

	private tokenCreateHasSideEffect(
		collection: SceneDocCollection,
		inputs: readonly Record<string, unknown>[],
		created: readonly SceneDoc[],
	): boolean {
		if (collection !== "tokens") {
			return false;
		}
		if (created.some((doc) => isCharacterToken(doc))) {
			return true;
		}
		return inputs.some(
			(input) =>
				(input.spawn !== undefined && input.spawn !== null) ||
				(typeof input.characterId === "string" && input.characterId.length > 0),
		);
	}

	create(
		collection: SceneDocCollection,
		docs: readonly Record<string, unknown>[],
	): Promise<string[]> {
		if (!this.deps.getPermissions().isGm) {
			return this.deps.create(collection, docs);
		}
		const epoch = this.epoch;
		return this.enqueue(async () => {
			this.assertActive(epoch);
			const ids = await this.deps.create(collection, docs);
			if (
				this.disposed ||
				epoch !== this.epoch ||
				!this.deps.getPermissions().isGm
			) {
				return ids;
			}
			if (docs.length === 0 && ids.length === 0) {
				return ids;
			}
			const createdById = this.docsByIds(collection, ids);
			const created = ids
				.map((id) => createdById.get(id))
				.filter((doc): doc is SceneDoc => doc !== undefined);
			if (this.tokenCreateHasSideEffect(collection, docs, created)) {
				this.recordIrreversible(collection, ids);
				return ids;
			}
			if (created.length !== ids.length || created.length === 0) {
				this.recordIrreversible(collection, ids);
				return ids;
			}
			this.pushEntry({
				kind: "create",
				collection,
				docs: created,
			});
			return ids;
		});
	}

	update(
		collection: SceneDocCollection,
		patches: readonly Record<string, unknown>[],
	): Promise<void> {
		if (!this.deps.getPermissions().isGm) {
			return this.deps.update(collection, patches);
		}
		const epoch = this.epoch;
		return this.enqueue(async () => {
			this.assertActive(epoch);
			const touchedIds = [
				...new Set(
					patches
						.map((patch) => (typeof patch.id === "string" ? patch.id : ""))
						.filter((id) => id.length > 0),
				),
			];
			const before = this.docsByIds(collection, touchedIds);
			await this.deps.update(collection, patches);
			if (
				this.disposed ||
				epoch !== this.epoch ||
				!this.deps.getPermissions().isGm
			) {
				return;
			}
			const after = this.docsByIds(collection, touchedIds);
			const missingBefore = touchedIds.some((id) => !before.has(id));
			const touchesCharacterLink =
				collection === "tokens" &&
				patches.some((patch) => {
					const id = typeof patch.id === "string" ? patch.id : "";
					const previous = before.get(id);
					if (!previous) {
						return false;
					}
					const previousRecord = recordOf(previous);
					return (
						(Object.hasOwn(patch, "characterId") &&
							!mapHistoryDeepEqual(
								patch.characterId,
								previousRecord.characterId,
							)) ||
						(Object.hasOwn(patch, "linked") &&
							!mapHistoryDeepEqual(patch.linked, previousRecord.linked))
					);
				});
			if (touchesCharacterLink) {
				this.recordIrreversible(collection, touchedIds);
				return;
			}
			if (missingBefore) {
				this.recordIrreversible(collection, touchedIds);
				return;
			}
			const changes: UpdateChange[] = [];
			let writebackMismatch = false;
			for (const patch of patches) {
				const id = typeof patch.id === "string" ? patch.id : "";
				const beforeDoc = before.get(id);
				const afterDoc = after.get(id);
				if (!beforeDoc || !afterDoc) {
					writebackMismatch = true;
					break;
				}
				const persistentFields = Object.keys(patch).filter(
					(key) =>
						PATCH_METADATA_KEYS[key] !== true && patch[key] !== undefined,
				);
				if (persistentFields.length === 0) {
					continue;
				}
				const afterRecord = recordOf(afterDoc);
				for (const field of persistentFields) {
					if (!mapHistoryDeepEqual(afterRecord[field], patch[field])) {
						writebackMismatch = true;
						break;
					}
				}
				if (writebackMismatch) {
					break;
				}
				const beforeRecord = recordOf(beforeDoc);
				const persistentChanged = persistentFields.some(
					(field) =>
						!mapHistoryDeepEqual(beforeRecord[field], afterRecord[field]),
				);
				if (!persistentChanged) {
					continue;
				}
				const change: UpdateChange = {
					id,
					before: beforeDoc,
					after: afterDoc,
					fields: persistentFields,
				};
				if (collection === "tokens") {
					const rawMovePath = patch.movePath;
					if (Array.isArray(rawMovePath) && rawMovePath.length > 0) {
						change.movePath = clone(rawMovePath);
					}
				}
				changes.push(change);
			}
			if (writebackMismatch) {
				this.recordIrreversible(collection, touchedIds);
				return;
			}
			if (changes.length === 0) {
				return;
			}
			this.pushEntry({
				kind: "update",
				collection,
				changes,
			});
		});
	}

	remove(
		collection: SceneDocCollection,
		ids: readonly string[],
	): Promise<void> {
		if (!this.deps.getPermissions().isGm) {
			return this.deps.remove(collection, ids);
		}
		const epoch = this.epoch;
		return this.enqueue(async () => {
			this.assertActive(epoch);
			const before = this.docsByIds(collection, ids);
			await this.deps.remove(collection, ids);
			if (
				this.disposed ||
				epoch !== this.epoch ||
				!this.deps.getPermissions().isGm
			) {
				return;
			}
			const removed = ids.map((id) => before.get(id));
			if (removed.some((doc) => !doc)) {
				this.recordIrreversible(collection, ids);
				return;
			}
			const docs = removed as SceneDoc[];
			if (
				collection === "tokens" &&
				docs.some((doc) => isCharacterToken(doc))
			) {
				this.recordIrreversible(collection, ids);
				return;
			}
			if (docs.length > 0) {
				this.pushEntry({
					kind: "remove",
					collection,
					docs,
				});
			}
		});
	}

	toggleDoor(
		wallId: string,
		action: "toggle" | "lock" | "unlock",
		run: () => Promise<void>,
	): Promise<void> {
		if (!this.deps.getPermissions().isGm) {
			return run();
		}
		const epoch = this.epoch;
		return this.enqueue(async () => {
			this.assertActive(epoch);
			const before = this.findDoc("walls", wallId);
			await run();
			if (
				this.disposed ||
				epoch !== this.epoch ||
				!this.deps.getPermissions().isGm
			) {
				return;
			}
			const after = this.findDoc("walls", wallId);
			if (!before || !after) {
				this.recordIrreversible("walls", [wallId]);
				return;
			}
			const beforeRecord = recordOf(before);
			const afterRecord = recordOf(after);
			const expected =
				action === "lock"
					? "locked"
					: action === "unlock"
						? beforeRecord.ds === "locked"
							? "closed"
							: beforeRecord.ds
						: beforeRecord.ds === "open"
							? "closed"
							: "open";
			if (mapHistoryDeepEqual(afterRecord.ds, beforeRecord.ds)) {
				if (!mapHistoryDeepEqual(expected, beforeRecord.ds)) {
					this.recordIrreversible("walls", [wallId]);
				}
				return;
			}
			if (!mapHistoryDeepEqual(afterRecord.ds, expected)) {
				this.recordIrreversible("walls", [wallId]);
				return;
			}
			this.pushEntry({
				kind: "update",
				collection: "walls",
				changes: [
					{
						id: wallId,
						before,
						after,
						fields: ["ds"],
					},
				],
			});
		});
	}

	undo(): Promise<MapHistoryResult> {
		if (!this.deps.getPermissions().isGm) {
			if (this.undoStack.length > 0 || this.redoStack.length > 0) {
				this.invalidate();
			}
			return Promise.resolve({ ok: false, reason: "permission" });
		}
		const epoch = this.epoch;
		return this.enqueue(() => this.replay("undo", epoch));
	}

	redo(): Promise<MapHistoryResult> {
		if (!this.deps.getPermissions().isGm) {
			if (this.undoStack.length > 0 || this.redoStack.length > 0) {
				this.invalidate();
			}
			return Promise.resolve({ ok: false, reason: "permission" });
		}
		const epoch = this.epoch;
		return this.enqueue(() => this.replay("redo", epoch));
	}

	private async replay(
		direction: "undo" | "redo",
		queuedEpoch: number,
	): Promise<MapHistoryResult> {
		if (this.disposed || queuedEpoch !== this.epoch) {
			return { ok: false, reason: "stale" };
		}
		if (this.busy) {
			return { ok: false, reason: "busy" };
		}
		const stack = direction === "undo" ? this.undoStack : this.redoStack;
		const entry = stack[stack.length - 1];
		if (!entry) {
			return { ok: false, reason: "empty" };
		}
		if (!this.deps.getPermissions().isGm) {
			this.invalidate();
			return { ok: false, reason: "permission" };
		}
		const epoch = this.epoch;
		this.busy = true;
		this.publish();
		try {
			await this.applyEntry(entry, direction);
			if (this.disposed || epoch !== this.epoch) {
				return { ok: false, reason: "stale" };
			}
			stack.pop();
			const target = direction === "undo" ? this.redoStack : this.undoStack;
			target.push(entry);
			if (target.length > MAX_MAP_HISTORY_ENTRIES) {
				target.splice(0, target.length - MAX_MAP_HISTORY_ENTRIES);
			}
			return { ok: true };
		} catch (error) {
			if (error instanceof HistoryConflictError) {
				return { ok: false, reason: "conflict" };
			}
			if (error instanceof HistoryPermissionError) {
				return { ok: false, reason: "permission" };
			}
			return { ok: false, reason: "failed", error };
		} finally {
			this.busy = false;
			if (!this.disposed) {
				this.publish();
			}
		}
	}

	private async applyEntry(
		entry: HistoryEntry,
		direction: "undo" | "redo",
	): Promise<void> {
		switch (entry.kind) {
			case "create":
				if (direction === "undo") {
					await this.deleteDocs(entry.collection, entry.docs);
				} else {
					entry.docs = await this.recreateDocs(entry.collection, entry.docs);
				}
				return;
			case "remove":
				if (direction === "undo") {
					entry.docs = await this.recreateDocs(entry.collection, entry.docs);
				} else {
					await this.deleteDocs(entry.collection, entry.docs);
				}
				return;
			case "update":
				await this.applyUpdate(entry.collection, entry.changes, direction);
		}
	}

	private async deleteDocs(
		collection: SceneDocCollection,
		docs: readonly SceneDoc[],
	): Promise<void> {
		const permissions = this.deps.getPermissions();
		if (!permissions.isGm) {
			throw new HistoryPermissionError();
		}
		for (const expected of docs) {
			const current = this.findDoc(collection, expected.id);
			if (!current) {
				throw new HistoryConflictError("missing document");
			}
			if (!sameDocContent(current, expected)) {
				throw new HistoryConflictError("document changed");
			}
			if (!permissions.canDelete(collection, current)) {
				throw new HistoryPermissionError();
			}
		}
		if (docs.length > 0) {
			await this.deps.remove(
				collection,
				docs.map((doc) => doc.id),
			);
		}
	}

	private async recreateDocs(
		collection: SceneDocCollection,
		docs: readonly SceneDoc[],
	): Promise<SceneDoc[]> {
		const permissions = this.deps.getPermissions();
		if (!permissions.isGm || !permissions.canCreate(collection)) {
			throw new HistoryPermissionError();
		}
		for (const doc of docs) {
			if (collection === "tokens" && isCharacterToken(doc)) {
				throw new HistoryPermissionError();
			}
			if (this.findDoc(collection, doc.id)) {
				throw new HistoryConflictError("document exists");
			}
		}
		const oldIds = docs.map((doc) => doc.id);
		const newIds = await this.deps.create(
			collection,
			docs.map((doc) => {
				const { id: _id, createdBy: _createdBy, ...rest } = recordOf(doc);
				return clone(rest);
			}),
		);
		if (newIds.length !== docs.length) {
			throw new Error("history recreate returned unexpected ids");
		}
		const after = this.docsByIds(collection, newIds);
		const recreated = docs.map((old, index) => {
			const newId = newIds[index];
			if (newId === undefined) {
				throw new Error("history recreate missed an id");
			}
			const actual = after.get(newId);
			return actual ?? { ...clone(old), id: newId };
		});
		oldIds.forEach((oldId, index) => {
			const newId = newIds[index];
			if (newId !== undefined && oldId !== newId) {
				this.remapDocId(collection, oldId, newId);
			}
		});
		return recreated;
	}

	private async applyUpdate(
		collection: SceneDocCollection,
		changes: readonly UpdateChange[],
		direction: "undo" | "redo",
	): Promise<void> {
		const permissions = this.deps.getPermissions();
		if (!permissions.isGm) {
			throw new HistoryPermissionError();
		}
		const patches: Record<string, unknown>[] = [];
		const targets: Array<{ change: UpdateChange; target: SceneDoc }> = [];
		for (const change of changes) {
			const current = this.findDoc(collection, change.id);
			if (!current) {
				throw new HistoryConflictError("missing document");
			}
			const expected = direction === "undo" ? change.after : change.before;
			for (const field of change.fields) {
				if (
					!mapHistoryDeepEqual(
						recordOf(current)[field],
						recordOf(expected)[field],
					)
				) {
					throw new HistoryConflictError("document changed");
				}
			}
			if (!permissions.canUpdate(collection, current, change.fields)) {
				throw new HistoryPermissionError();
			}
			const target = direction === "undo" ? change.before : change.after;
			const patch: Record<string, unknown> = {
				id: change.id,
			};
			for (const field of change.fields) {
				patch[field] = clone(recordOf(target)[field]);
			}
			if (
				collection === "tokens" &&
				change.movePath &&
				change.movePath.length > 0
			) {
				patch.movePath =
					direction === "undo"
						? clone([...change.movePath].reverse())
						: clone(change.movePath);
			}
			targets.push({ change, target });
			patches.push(patch);
		}
		if (patches.length > 0) {
			await this.deps.update(collection, patches);
			const actualByIds = this.docsByIds(
				collection,
				patches.map((patch) => (typeof patch.id === "string" ? patch.id : "")),
			);
			for (const { change, target } of targets) {
				const actual = actualByIds.get(change.id);
				if (!actual) {
					throw new HistoryConflictError("missing document");
				}
				const actualRecord = recordOf(actual);
				const targetRecord = recordOf(target);
				for (const field of change.fields) {
					if (!mapHistoryDeepEqual(actualRecord[field], targetRecord[field])) {
						throw new HistoryConflictError("document changed");
					}
				}
			}
		}
	}

	private remapDocId(
		collection: SceneDocCollection,
		oldId: string,
		newId: string,
	): void {
		for (const stack of [this.undoStack, this.redoStack]) {
			for (const entry of stack) {
				if (entry.collection !== collection) {
					continue;
				}
				if (entry.kind === "update") {
					for (const change of entry.changes) {
						if (change.id === oldId) {
							change.id = newId;
						}
						if (change.before.id === oldId) {
							change.before.id = newId;
						}
						if (change.after.id === oldId) {
							change.after.id = newId;
						}
					}
				} else {
					for (const doc of entry.docs) {
						if (doc.id === oldId) {
							doc.id = newId;
						}
					}
				}
			}
		}
	}
}

const mapHistories = new WeakMap<object, MapHistory>();

export function registerMapHistory(
	store: SceneDocStore,
	history: MapHistory,
): void {
	mapHistories.set(store, history);
}

export function getMapHistory(store: SceneDocStore): MapHistory | null {
	return mapHistories.get(store) ?? null;
}
