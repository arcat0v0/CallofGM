import {
	sceneLevelExists,
	levelOfDoc,
	type MapLevel,
	type SceneDoc,
	type SceneDocCollection,
	type SceneLevelId,
} from "@cogm/shared";
import type {
	SceneDocCreateInput,
	SceneDocPatch,
	SceneDocStore,
	SceneDocStoreChange,
} from "./scene-doc-store";

/** Project one floor through the existing store interface so tools and renderers share visibility. */
export class LevelSceneDocStore implements SceneDocStore {
	private readonly listeners = new Set<(change: SceneDocStoreChange) => void>();
	private readonly unsubscribe: () => void;
	private levelId: SceneLevelId = null;
	private tokenId: string | undefined;
	private readonly projections = new Map<SceneDocCollection, {
		source: readonly SceneDoc[];
		levels: readonly MapLevel[];
		levelId: SceneLevelId;
		docs: readonly SceneDoc[];
	}>();

	constructor(private readonly source: SceneDocStore) {
		this.levelId = this.viewerLevel();
		this.unsubscribe = source.subscribe((change) => this.onChange(change));
	}

	get kind() { return this.source.kind; }
	get permissions() { return this.source.permissions; }
	get temp() { return this.source.temp; }
	getSceneId() { return this.source.getSceneId(); }
	getSceneName() { return this.source.getSceneName(); }
	getMapConfig() { return this.source.getMapConfig(); }
	getLevelId() { return this.levelId; }

	private validLevel(id: SceneLevelId): SceneLevelId {
		const config = this.getMapConfig();
		return config && sceneLevelExists(config, id) ? id : null;
	}

	private viewerLevel(): SceneLevelId {
		if (this.permissions.isGm) return this.validLevel(this.levelId);
		const selected = this.tokenId ? this.source.getDoc("tokens", this.tokenId) : undefined;
		const token = selected && this.permissions.ownsToken(selected) ? selected :
			this.source.getDocs("tokens").find((candidate) => this.permissions.ownsToken(candidate));
		return this.validLevel(token?.levelId ?? null);
	}

	private changeLevel(id: SceneLevelId): boolean {
		if (id === this.levelId) return false;
		this.levelId = id;
		this.emit({ type: "reset", levelChanged: true });
		return true;
	}

	setLevelId(id: SceneLevelId): void {
		if (this.permissions.isGm) this.changeLevel(this.validLevel(id));
	}

	followToken(id: string | undefined): void {
		const token = id ? this.source.getDoc("tokens", id) : undefined;
		if (this.permissions.isGm || !token || !this.permissions.ownsToken(token)) return;
		this.tokenId = token.id;
		this.changeLevel(this.viewerLevel());
	}

	private visible(doc: SceneDoc): boolean {
		const config = this.getMapConfig();
		return (config ? levelOfDoc(config, doc) : null) === this.levelId;
	}

	getDocs<C extends SceneDocCollection>(collection: C): readonly SceneDoc<C>[] {
		const docs = this.source.getDocs(collection);
		const config = this.getMapConfig();
		if (!config?.levels.length) return docs;
		const existing = this.projections.get(collection);
		if (existing?.source === docs && existing.levels === config.levels && existing.levelId === this.levelId) {
			return existing.docs as readonly SceneDoc<C>[];
		}
		// Geometry caches use stable document arrays as the key while wall and light data are unchanged.
		const filtered = docs.filter((doc) => levelOfDoc(config, doc) === this.levelId);
		this.projections.set(collection, { source: docs, levels: config.levels, levelId: this.levelId, docs: filtered });
		return filtered;
	}

	getDoc<C extends SceneDocCollection>(collection: C, id: string): SceneDoc<C> | undefined {
		const doc = this.source.getDoc(collection, id);
		return doc && this.visible(doc) ? doc : undefined;
	}

	getRegionsAcrossLevels() { return this.source.getDocs("regions"); }

	subscribe(listener: (change: SceneDocStoreChange) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(change: SceneDocStoreChange): void {
		for (const listener of [...this.listeners]) listener(change);
	}

	private onChange(change: SceneDocStoreChange): void {
		if (change.type === "reset") {
			this.tokenId = undefined;
			this.levelId = null;
			this.levelId = this.viewerLevel();
			this.emit(change);
			return;
		}
		if (this.changeLevel(this.viewerLevel())) return;
		if (change.type === "config" && change.previous?.levels.some(({ id }) =>
			!sceneLevelExists(change.config, id))) {
			this.emit({ type: "reset", levelChanged: true });
			return;
		}
		if (change.type !== "docs") {
			this.emit(change);
			return;
		}
		this.emit({
			...change,
			added: change.added.filter((doc) => this.visible(doc)),
			updated: change.updated.filter((doc) => this.visible(doc)),
			removedIds: [...change.removedIds, ...change.updated.filter((doc) => !this.visible(doc)).map(({ id }) => id)],
		});
	}

	create<C extends SceneDocCollection>(collection: C, docs: readonly SceneDocCreateInput<C>[]) {
		if (this.levelId === null) return this.source.create(collection, docs);
		const level = this.getMapConfig()?.levels.find(({ id }) => id === this.levelId);
		return this.source.create(collection, docs.map((doc) => ({
			...collection === "tokens" && level ? { elevation: level.bottom } : {},
			...doc,
			levelId: this.levelId,
		})));
	}

	update<C extends SceneDocCollection>(collection: C, patches: readonly SceneDocPatch<C>[]) {
		return this.source.update(collection, patches);
	}

	remove(collection: SceneDocCollection, ids: readonly string[]) {
		return this.source.remove(collection, ids);
	}

	toggleDoor(id: string, action?: "toggle" | "lock" | "unlock") {
		return this.source.toggleDoor?.(id, action) ?? Promise.resolve();
	}

	dispose(): void {
		this.unsubscribe();
		this.listeners.clear();
		this.source.dispose();
	}
}
