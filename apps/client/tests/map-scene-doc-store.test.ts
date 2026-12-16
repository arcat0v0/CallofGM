import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	defaultMapConfig,
	emptySceneDocs,
	type MapTempClientMessage,
	type SceneActor,
	type SceneDoc,
	type SessionSnapshotPayload,
} from "@cogm/shared";
import {
	emptyMapSceneState,
	type MapSceneState,
} from "../src/features/map/store/map-state";
import { ModuleSceneDocStore } from "../src/features/map/store/module-scene-doc-store";
import {
	chunk,
	createScenePermissions,
	createTrailingThrottle,
	diffSceneState,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import {
	SessionSceneDocStore,
	type SessionSceneDocStoreDeps,
	sceneActorFromPlayState,
} from "../src/features/map/store/session-scene-doc-store";
import { settleMapCommand } from "../src/stores/play/slices/map-slice";
import { usePlayStore } from "../src/stores/play-store";

const SCENE = "scene-1";

function token(id: string, sort: number, over: Partial<SceneDoc<"tokens">> = {}) {
	return {
		id,
		sort,
		hidden: false,
		createdBy: null,
		x: 0,
		y: 0,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		img: null,
		name: id,
		displayName: "owner-hover",
		displayBars: "owner-hover",
		disposition: "neutral",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
		...over,
	} as SceneDoc<"tokens">;
}

const SHARED_CONFIG = defaultMapConfig();

function stateWith(tokens: SceneDoc<"tokens">[], config = SHARED_CONFIG): MapSceneState {
	return {
		...emptyMapSceneState(),
		mapScene: { id: SCENE, name: "Cave", config },
		mapDocs: { ...emptyMapSceneState().mapDocs, tokens },
	};
}

describe("diffSceneState", () => {
	test("entering, leaving or switching a map scene is a reset", () => {
		expect(diffSceneState(emptyMapSceneState(), stateWith([]))).toEqual([
			{ type: "reset" },
		]);
		expect(diffSceneState(stateWith([]), emptyMapSceneState())).toEqual([
			{ type: "reset" },
		]);
		const other = stateWith([]);
		other.mapScene = { ...other.mapScene!, id: "scene-2" };
		expect(diffSceneState(stateWith([]), other)).toEqual([{ type: "reset" }]);
	});

	test("identical states produce no changes", () => {
		const state = stateWith([token("a", 1)]);
		expect(diffSceneState(state, state)).toEqual([]);
	});

	test("a new config object in the same scene is a config change", () => {
		const before = stateWith([]);
		const next = defaultMapConfig({ padding: 0.1 });
		const after = stateWith([], next);
		const changes = diffSceneState(before, after);
		expect(changes).toEqual([
			{ type: "config", config: next, previous: before.mapScene!.config },
		]);
	});

	test("docs diff reports added, updated and removed by id", () => {
		const a = token("a", 1);
		const b = token("b", 2);
		const before = stateWith([a, b]);
		const a2 = { ...a, x: 10 };
		const c = token("c", 3);
		const after = stateWith([a2, c]);
		const [change] = diffSceneState(before, after);
		expect(change).toEqual({
			type: "docs",
			collection: "tokens",
			added: [c],
			updated: [a2],
			removedIds: ["b"],
		});
	});

	test("only changed collections are reported", () => {
		const before = stateWith([token("a", 1)]);
		const after: MapSceneState = {
			...before,
			mapDocs: { ...before.mapDocs, tiles: [] },
		};
		// tiles 数组换成了新的空数组，但内容没变：不产生变化
		expect(diffSceneState(before, after)).toEqual([]);
	});

	test("a pure reorder (sort change with identical docs) still notifies", () => {
		const a = token("a", 1);
		const b = token("b", 2);
		const [change] = diffSceneState(stateWith([a, b]), stateWith([b, a]));
		expect(change).toMatchObject({
			type: "docs",
			collection: "tokens",
			added: [],
			removedIds: [],
		});
	});
});

describe("scene permissions", () => {
	const policy = { allowPlayerDrawings: true };
	const gm: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
	const pc: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "c1" };
	const ob: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };

	test("GM can do everything; OB nothing", () => {
		const gmPerms = createScenePermissions(gm, policy);
		const obPerms = createScenePermissions(ob, policy);
		expect(gmPerms.isGm).toBe(true);
		for (const collection of ["tokens", "tiles", "fogReveals"] as const) {
			expect(gmPerms.canCreate(collection)).toBe(true);
			expect(obPerms.canCreate(collection)).toBe(false);
		}
	});

	test("a player moves only tokens they own and cannot edit other fields", () => {
		const perms = createScenePermissions(pc, policy);
		const mine = token("m", 1, { characterId: "c1" });
		const viaOwners = token("o", 1, { ownerUserIds: ["u1"] });
		const theirs = token("t", 1, { characterId: "c2" });
		expect(perms.ownsToken(mine)).toBe(true);
		expect(perms.ownsToken(viaOwners)).toBe(true);
		expect(perms.ownsToken(theirs)).toBe(false);
		expect(perms.canUpdate("tokens", mine, ["x", "y", "rotation"])).toBe(true);
		expect(perms.canUpdate("tokens", mine, ["name"])).toBe(false);
		expect(perms.canUpdate("tokens", theirs, ["x"])).toBe(false);
		expect(perms.canUpdate("tokens", token("l", 1, { characterId: "c1", locked: true }), ["x"])).toBe(false);
	});

	test("drawings follow the session policy, templates are always allowed for players", () => {
		const open = createScenePermissions(pc, { allowPlayerDrawings: true });
		const closed = createScenePermissions(pc, { allowPlayerDrawings: false });
		expect(open.canCreate("drawings")).toBe(true);
		expect(closed.canCreate("drawings")).toBe(false);
		expect(closed.canCreate("templates")).toBe(true);
		expect(open.canCreate("tiles")).toBe(false);
	});

	test("player deletes only their own templates", () => {
		const perms = createScenePermissions(pc, policy);
		const own = { id: "t", sort: 0, hidden: false, createdBy: "u1" } as SceneDoc<"templates">;
		const foreign = { ...own, createdBy: "someone" } as SceneDoc<"templates">;
		expect(perms.canDelete("templates", own)).toBe(true);
		expect(perms.canDelete("templates", foreign)).toBe(false);
	});
});

describe("helpers", () => {
	test("chunk splits into batches of at most the size", () => {
		expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
		expect(chunk([], 3)).toEqual([]);
		expect(chunk(Array.from({ length: 450 }, (_, i) => i), 200).map((b) => b.length)).toEqual([200, 200, 50]);
	});

	test("trailing throttle sends immediately, coalesces, then sends the last value", () => {
		let now = 0;
		const timers: Array<{ fn: () => void; at: number; id: number }> = [];
		let nextId = 1;
		const sent: number[] = [];
		const throttle = createTrailingThrottle<number>(100, (value) => sent.push(value), {
			now: () => now,
			setTimeout: (fn, ms) => {
				const id = nextId++;
				timers.push({ fn, at: now + ms, id });
				return id;
			},
			clearTimeout: (handle) => {
				const index = timers.findIndex((timer) => timer.id === handle);
				if (index >= 0) timers.splice(index, 1);
			},
		});
		const advance = (ms: number) => {
			now += ms;
			for (const timer of [...timers]) {
				if (timer.at <= now) {
					timers.splice(timers.indexOf(timer), 1);
					timer.fn();
				}
			}
		};
		throttle.push(1);
		expect(sent).toEqual([1]);
		now = 10;
		throttle.push(2);
		throttle.push(3);
		expect(sent).toEqual([1]);
		advance(100);
		expect(sent).toEqual([1, 3]);
		// 窗口过后再发：立即发送
		now = 500;
		throttle.push(4);
		expect(sent).toEqual([1, 3, 4]);
		// flush 取消待发并立即发送
		now = 510;
		throttle.push(5);
		throttle.flush(6);
		advance(1000);
		expect(sent).toEqual([1, 3, 4, 6]);
	});
});

function snapshot(over: Partial<SessionSnapshotPayload> = {}): SessionSnapshotPayload {
	return {
		viewer: { isGm: false, seatRole: "pc", holderKind: "user", holderId: "u1" },
		session: {
			id: "s1",
			name: null,
			moduleId: "m1",
			moduleName: "模组",
			ruleId: "coc7e",
			themeId: null,
			status: "active",
			phase: "free_discussion",
			currentSceneId: null,
			lastEventId: 0,
			settings: {
				sharePcSheets: true,
				obSeePcState: true,
				diceSkin: "olive",
				allowPlayerDrawings: true,
				shareCursors: true,
				showMapPortraits: false,
			},
		},
		currentScene: {
			id: "module-scene",
			name: "Cave",
			bgAssetId: null,
			kind: "map",
			sessionSceneId: SCENE,
			map: defaultMapConfig(),
		},
		sceneDocs: {
			sceneId: SCENE,
			docs: {
				...emptySceneDocs(),
				tokens: [token("a", 1), token("b", 2)],
			},
		},
		characters: [
			{
				characterId: "c1",
				name: "Ann",
				kind: "pc",
				ruleId: "coc7e",
				currentExpressionKey: null,
				state: null,
				portraits: [],
				claim: {
					holderKind: "user",
					holderId: "u1",
					displayName: null,
					role: "pc",
				},
			},
		],
		bgm: null,
		recentHistory: [],
		history: { beforeEventId: null, hasMore: false },
		visibleHandouts: [],
		pendingCheckRequests: [],
		...over,
	} as unknown as SessionSnapshotPayload;
}

function event(type: string, payload: unknown, eventId: number) {
	usePlayStore.getState().applyMessage({
		protocolVersion: 1,
		eventId,
		type,
		occurredAt: 1,
		payload,
	});
}

describe("play store map slice", () => {
	beforeEach(() => usePlayStore.getState().reset());
	afterEach(() => usePlayStore.getState().reset());

	test("GM keeps standalone maps across scene switches and snapshots without leaking the list to players", () => {
		const template = { id: SCENE, name: "Cave", moduleSceneId: "module-scene" };
		const gm = snapshot({
			viewer: { isGm: true, holderKind: "user", holderId: "gm", seatRole: null },
			sessionMaps: [template],
		});
		const { applySnapshot } = usePlayStore.getState();
		applySnapshot(gm, 0);
		const change = {
			sceneId: "local", sessionSceneId: "local", kind: "map",
			bgAssetId: null, name: "Dock", map: defaultMapConfig(),
		};
		event("scene:changed", change, 1);
		event("scene:changed", { sceneId: "stage", name: "Night", bgAssetId: null }, 2);
		expect(usePlayStore.getState().mapScene).toBeNull();
		const local = { id: "local", name: "Dock", moduleSceneId: null };
		expect(usePlayStore.getState().sessionMaps).toEqual([template, local]);
		event("scene:changed", change, 3);
		event("scene:map-updated", { sceneId: "local", name: "Pier", map: change.map }, 4);
		expect(usePlayStore.getState().sessionMaps).toEqual([template, { ...local, name: "Pier" }]);
		applySnapshot({ ...gm, sessionMaps: [local] }, 5);
		expect(usePlayStore.getState().sessionMaps).toEqual([local]);
		applySnapshot(snapshot(), 6);
		event("scene:changed", change, 7);
		expect(usePlayStore.getState().sessionMaps).toEqual([]);
		expect(usePlayStore.getState().mapScene?.id).toBe("local");
	});

	test("exploration reset is a repeatable scene-scoped invalidation signal", () => {
		const message = { protocolVersion: 1 as const, type: "fog-exploration:reset", payload: { sceneId: SCENE } };
		usePlayStore.getState().applyMessage(message);
		const first = usePlayStore.getState().fogExplorationReset;
		expect(first).toEqual({ sceneId: SCENE });
		usePlayStore.getState().applyMessage(message);
		expect(usePlayStore.getState().fogExplorationReset).not.toBe(first);
		usePlayStore.getState().applyMessage({ ...message, payload: {} });
		expect(usePlayStore.getState().fogExplorationReset).toEqual(first);
	});

	test("snapshot hydrates the map scene and docs", () => {
		usePlayStore.getState().applySnapshot(snapshot(), 5);
		const state = usePlayStore.getState();
		expect(state.mapScene?.id).toBe(SCENE);
		expect(state.mapDocs.tokens.map((doc) => doc.id)).toEqual(["a", "b"]);
	});

	test("a stage snapshot leaves the map slice empty", () => {
		usePlayStore.getState().applySnapshot(
			snapshot({ currentScene: null, sceneDocs: null }),
			0,
		);
		expect(usePlayStore.getState().mapScene).toBeNull();
	});

	test("scene:changed + scene-doc events drive the slice end to end", () => {
		usePlayStore.getState().applySnapshot(
			snapshot({ currentScene: null, sceneDocs: null }),
			0,
		);
		event(
			"scene:changed",
			{
				sceneId: "module-scene",
				name: "Cave",
				bgAssetId: null,
				kind: "map",
				sessionSceneId: SCENE,
				map: defaultMapConfig(),
			},
			1,
		);
		expect(usePlayStore.getState().mapScene?.id).toBe(SCENE);
		expect(usePlayStore.getState().scene?.name).toBe("Cave");

		event(
			"scene-doc:snapshot",
			{ sceneId: SCENE, docs: { tokens: [token("a", 1)] } },
			2,
		);
		expect(usePlayStore.getState().mapDocs.tokens).toHaveLength(1);

		event(
			"scene-doc:created",
			{ sceneId: SCENE, collection: "tokens", docs: [token("b", 2)] },
			3,
		);
		event(
			"scene-doc:updated",
			{ sceneId: SCENE, collection: "tokens", docs: [token("a", 1, { x: 40 })] },
			4,
		);
		expect(usePlayStore.getState().mapDocs.tokens.map((d) => [d.id, d.x])).toEqual([
			["a", 40],
			["b", 0],
		]);
		event(
			"scene-doc:deleted",
			{ sceneId: SCENE, collection: "tokens", ids: ["a"] },
			5,
		);
		expect(usePlayStore.getState().mapDocs.tokens.map((d) => d.id)).toEqual(["b"]);

		const config = defaultMapConfig({ padding: 0.1 });
		event("scene:map-updated", { sceneId: SCENE, name: "Cave+", map: config }, 6);
		expect(usePlayStore.getState().mapScene).toEqual({
			id: SCENE,
			name: "Cave+",
			config,
		});

		event(
			"scene:changed",
			{ sceneId: "hall", name: "Hall", bgAssetId: null, kind: "stage", sessionSceneId: null, map: null },
			7,
		);
		expect(usePlayStore.getState().mapScene).toBeNull();
		expect(usePlayStore.getState().mapDocs.tokens).toEqual([]);
		expect(usePlayStore.getState().lastEventId).toBe(7);
	});

	test("direct map:* messages feed the temp state and prune clears it", () => {
		usePlayStore.getState().applySnapshot(snapshot(), 0);
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			type: "map:cursor",
			payload: {
				from: { holderKey: "user:9", name: "Bo", isGm: false, color: "c" },
				message: { type: "map:cursor", sceneId: SCENE, position: { x: 1, y: 2 } },
			},
		});
		expect(Object.keys(usePlayStore.getState().mapTemp.cursors)).toEqual(["user:9"]);
		usePlayStore.getState().pruneMapTemp(Date.now() + 60_000);
		expect(usePlayStore.getState().mapTemp.cursors).toEqual({});
	});

	test("sceneActorFromPlayState resolves the claimed PC and the account id", () => {
		usePlayStore.getState().applySnapshot(snapshot(), 0);
		expect(sceneActorFromPlayState(usePlayStore.getState())).toEqual({
			isGm: false,
			userId: "u1",
			seatRole: "pc",
			characterId: "c1",
		});
	});
});

describe("SessionSceneDocStore", () => {
	beforeEach(() => {
		usePlayStore.getState().reset();
		usePlayStore.getState().applySnapshot(snapshot(), 0);
	});
	afterEach(() => usePlayStore.getState().reset());

	function fakeDeps() {
		const commands: Array<{ type: string; payload: Record<string, unknown>; id: string }> = [];
		const temp: MapTempClientMessage[] = [];
		const waiters = new Map<string, { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void }>();
		let counter = 0;
		const deps: SessionSceneDocStoreDeps = {
			sendCommand: (type, payload) => {
				const id = `cmd-${++counter}`;
				commands.push({ type, payload: payload as Record<string, unknown>, id });
				return id;
			},
			waitForCommand: (id) =>
				new Promise((resolve, reject) => {
					waiters.set(id, { resolve, reject });
				}),
			sendTemp: (message) => {
				temp.push(message);
				return true;
			},
			setInterval: () => 1,
			clearInterval: () => undefined,
			now: () => 1000,
		};
		return { deps, commands, temp, waiters };
	}

	test("reads docs, config and scene info from the play store", () => {
		const { deps } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		expect(store.kind).toBe("session");
		expect(store.getSceneId()).toBe(SCENE);
		expect(store.getSceneName()).toBe("Cave");
		expect(store.getMapConfig()).not.toBeNull();
		expect(store.getDocs("tokens").map((doc) => doc.id)).toEqual(["a", "b"]);
		expect(store.getDoc("tokens", "b")?.id).toBe("b");
		expect(store.getDoc("tokens", "missing")).toBeUndefined();
		expect(store.permissions.isGm).toBe(false);
		store.dispose();
	});

	test("subscribe delivers fine-grained changes and unsubscribes cleanly", () => {
		const { deps } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		const changes: SceneDocStoreChange[] = [];
		const off = store.subscribe((change) => changes.push(change));
		event(
			"scene-doc:updated",
			{ sceneId: SCENE, collection: "tokens", docs: [token("a", 1, { x: 7 })] },
			1,
		);
		expect(changes).toEqual([
			{
				type: "docs",
				collection: "tokens",
				added: [],
				updated: [expect.objectContaining({ id: "a", x: 7 })],
				removedIds: [],
			},
		]);
		changes.length = 0;
		event(
			"scene:changed",
			{ sceneId: "hall", name: "Hall", bgAssetId: null, kind: "stage", sessionSceneId: null, map: null },
			2,
		);
		expect(changes).toEqual([{ type: "reset" }]);
		off();
		changes.length = 0;
		event("scene-doc:created", { sceneId: SCENE, collection: "tokens", docs: [] }, 3);
		expect(changes).toEqual([]);
		store.dispose();
	});

	test("changing the viewer's seat reports an access change", () => {
		const { deps } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		const changes: SceneDocStoreChange[] = [];
		store.subscribe((change) => changes.push(change));
		usePlayStore.getState().applySnapshot(
			snapshot({ viewer: { isGm: true, seatRole: null, holderKind: "user", holderId: "gm" } }),
			1,
		);
		expect(changes.some((change) => change.type === "access")).toBe(true);
		expect(store.permissions.isGm).toBe(true);
		store.dispose();
	});

	test("create sends scene-doc:create with the active scene id and resolves with the new ids", async () => {
		const { deps, commands, waiters } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		const pending = store.create("tokens", [{ x: 5, y: 6, name: "Goblin" }]);
		expect(commands).toHaveLength(1);
		expect(commands[0]).toMatchObject({
			type: "scene-doc:create",
			payload: { sceneId: SCENE, collection: "tokens", docs: [{ x: 5, y: 6, name: "Goblin" }] },
		});
		waiters.get("cmd-1")?.resolve({ ids: ["new-1"] });
		expect(await pending).toEqual(["new-1"]);
		store.dispose();
	});

	test("update and remove wrap docs and ids; batches over 200 are split", async () => {
		const { deps, commands, waiters } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		const update = store.update("tokens", [{ id: "a", x: 9 }]);
		waiters.get("cmd-1")?.resolve({});
		await update;
		expect(commands[0]).toMatchObject({
			type: "scene-doc:update",
			payload: { docs: [{ id: "a", x: 9 }] },
		});

		const ids = Array.from({ length: 450 }, (_, index) => `id-${index}`);
		const removal = store.remove("tokens", ids);
		for (let step = 2; step <= 4; step += 1) {
			await new Promise((resolve) => setTimeout(resolve, 0));
			waiters.get(`cmd-${step}`)?.resolve({});
		}
		await removal;
		const deleted = commands.filter((command) => command.type === "scene-doc:delete");
		expect(deleted.map((command) => (command.payload.docs as unknown[]).length)).toEqual([200, 200, 50]);
		expect(deleted[0]?.payload.docs).toEqual([{ id: "id-0" }, { id: "id-1" }, ...ids.slice(2, 200).map((id) => ({ id }))]);
		store.dispose();
	});

	test("door controls send a scene-scoped command and surface locked replies", async () => {
		const { deps, commands } = fakeDeps();
		const { waitForMapCommand } = await import("../src/stores/play/slices/map-slice");
		const store = new SessionSceneDocStore(usePlayStore, { ...deps, waitForCommand: waitForMapCommand });
		const attempt = store.toggleDoor("mystery-door");
		expect(commands[0]).toMatchObject({
			type: "door:toggle",
			payload: { sceneId: SCENE, wallId: "mystery-door", action: "toggle" },
		});
		settleMapCommand("cmd-1", { ok: false, code: "DOOR_LOCKED", message: "locked" });
		await expect(attempt).rejects.toMatchObject({ code: "DOOR_LOCKED" });
		const unlock = store.toggleDoor("mystery-door", "unlock");
		expect(commands[1]?.payload.action).toBe("unlock");
		settleMapCommand("cmd-2", { ok: true, payload: { ds: "closed" } });
		await expect(unlock).resolves.toBeUndefined();
		store.dispose();
	});

	test("a rejected command rejects the promise", async () => {
		const { deps, waiters } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		const pending = store.update("tokens", [{ id: "a", x: 1 }]);
		waiters.get("cmd-1")?.reject(new Error("forbidden"));
		await expect(pending).rejects.toThrow("forbidden");
		store.dispose();
	});

	test("commands fail fast without a map scene or a connection", async () => {
		const { deps } = fakeDeps();
		const disconnected = new SessionSceneDocStore(usePlayStore, {
			...deps,
			sendCommand: () => null,
		});
		await expect(disconnected.update("tokens", [{ id: "a" }])).rejects.toThrow("Not connected");
		disconnected.dispose();

		usePlayStore.getState().applySnapshot(snapshot({ currentScene: null, sceneDocs: null }), 1);
		const noScene = new SessionSceneDocStore(usePlayStore, deps);
		await expect(noScene.create("tokens", [{ x: 1, y: 1 }])).rejects.toThrow("No active map scene");
		noScene.dispose();
	});

	test("the play store's command reply plumbing settles waiting commands", async () => {
		const store = new SessionSceneDocStore(usePlayStore, {
			...fakeDeps().deps,
			sendCommand: () => "real-cmd",
			waitForCommand: (await import("../src/stores/play/slices/map-slice")).waitForMapCommand,
		});
		const pending = store.create("tokens", [{ x: 1, y: 1 }]);
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			commandId: "real-cmd",
			type: "command:accepted",
			payload: { ids: ["srv-1"] },
		});
		expect(await pending).toEqual(["srv-1"]);

		const rejected = store.update("tokens", [{ id: "a" }]);
		settleMapCommand("real-cmd", { ok: false, code: "FORBIDDEN", message: "nope" });
		await expect(rejected).rejects.toThrow("nope");
		store.dispose();
	});

	test("temp channel sends scoped, throttled messages and clears immediately", () => {
		const { deps, temp } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		store.temp.sendPing({ x: 1, y: 2 }, "alert");
		expect(temp.at(-1)).toEqual({
			type: "map:ping",
			sceneId: SCENE,
			position: { x: 1, y: 2 },
			style: "alert",
		});
		store.temp.sendRuler([{ x: 0, y: 0 }, { x: 10, y: 0 }], { gmOnly: true });
		expect(temp.at(-1)).toMatchObject({ type: "map:ruler", gmOnly: true });
		store.temp.sendRuler([]);
		expect(temp.at(-1)).toEqual({ type: "map:ruler", sceneId: SCENE, waypoints: [] });
		store.temp.sendDragPreview("a", { x: 3, y: 4 });
		store.temp.sendDragPreview("a", null);
		expect(temp.at(-1)).toEqual({
			type: "map:drag-preview",
			sceneId: SCENE,
			tokenId: "a",
			position: null,
		});
		store.temp.sendCursor(null);
		expect(temp.at(-1)).toEqual({ type: "map:cursor", sceneId: SCENE, position: null });
		store.dispose();
	});

	test("temp channel does nothing outside a map scene", () => {
		usePlayStore.getState().applySnapshot(snapshot({ currentScene: null, sceneDocs: null }), 1);
		const { deps, temp } = fakeDeps();
		const store = new SessionSceneDocStore(usePlayStore, deps);
		store.temp.sendPing({ x: 0, y: 0 });
		store.temp.sendCursor({ x: 0, y: 0 });
		expect(temp).toEqual([]);
		store.dispose();
	});

	test("temp subscribers see remote state and the prune timer lives only while subscribed", () => {
		const { deps } = fakeDeps();
		const started: number[] = [];
		const cleared: unknown[] = [];
		const store = new SessionSceneDocStore(usePlayStore, {
			...deps,
			setInterval: (_fn, ms) => {
				started.push(ms);
				return "timer";
			},
			clearInterval: (handle) => cleared.push(handle),
		});
		let notifications = 0;
		const off = store.temp.subscribe(() => {
			notifications += 1;
		});
		expect(started).toEqual([1000]);
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			type: "map:ping",
			payload: {
				from: { holderKey: "user:9", name: "Bo", isGm: false, color: "c" },
				message: { type: "map:ping", sceneId: SCENE, position: { x: 1, y: 2 }, style: "ping" },
			},
		});
		expect(notifications).toBe(1);
		expect(store.temp.getState().pings).toHaveLength(1);
		off();
		expect(cleared).toEqual(["timer"]);
		store.dispose();
	});
});

describe("ModuleSceneDocStore", () => {
	function make() {
		const calls: Array<{ path: string; method: string; body: unknown }> = [];
		let counter = 0;
		const request = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
			const method = init.method ?? "GET";
			const body = init.body ? JSON.parse(String(init.body)) : undefined;
			calls.push({ path, method, body });
			if (method === "GET") {
				return {
					sceneId: "ms-1",
					docs: { ...emptySceneDocs(), tokens: [token("seed", 1)] },
				} as T;
			}
			if (method === "POST") {
				return { docs: body.docs.map((doc: object) => ({ ...token(`new-${++counter}`, counter), ...doc })) } as T;
			}
			if (method === "PATCH") {
				return { docs: body.docs.map((doc: { id: string }) => token(doc.id, 1, doc as Partial<SceneDoc<"tokens">>)) } as T;
			}
			return { ids: body.docs.map((doc: { id: string }) => doc.id) } as T;
		};
		const store = new ModuleSceneDocStore({
			sceneId: "ms-1",
			name: "Template",
			config: defaultMapConfig(),
			request,
		});
		return { store, calls };
	}

	test("load fetches the docs and notifies a docs change", async () => {
		const { store, calls } = make();
		const changes: SceneDocStoreChange[] = [];
		store.subscribe((change) => changes.push(change));
		await store.load();
		expect(calls[0]).toMatchObject({ path: "/gm/scenes/ms-1/docs", method: "GET" });
		expect(store.getDocs("tokens").map((doc) => doc.id)).toEqual(["seed"]);
		expect(changes).toMatchObject([{ type: "docs", collection: "tokens", added: [expect.objectContaining({ id: "seed" })] }]);
	});

	test("create, update and remove call the REST routes and apply the returned docs", async () => {
		const { store, calls } = make();
		await store.load();
		const ids = await store.create("tokens", [{ x: 1, y: 2 }]);
		expect(ids).toEqual(["new-1"]);
		expect(calls.at(-1)).toMatchObject({ path: "/gm/scenes/ms-1/docs/tokens", method: "POST", body: { docs: [{ x: 1, y: 2 }] } });
		expect(store.getDocs("tokens")).toHaveLength(2);

		await store.update("tokens", [{ id: "seed", x: 77 }]);
		expect(calls.at(-1)).toMatchObject({ method: "PATCH" });
		expect(store.getDoc("tokens", "seed")?.x).toBe(77);

		await store.remove("tokens", ["seed"]);
		expect(calls.at(-1)).toMatchObject({ method: "DELETE", body: { docs: [{ id: "seed" }] } });
		expect(store.getDoc("tokens", "seed")).toBeUndefined();
	});

	test("config updates notify, the module store is GM-only with no temp channel", () => {
		const { store } = make();
		const changes: SceneDocStoreChange[] = [];
		store.subscribe((change) => changes.push(change));
		const next = defaultMapConfig({ padding: 0.05 });
		store.setMapConfig(next);
		expect(store.getMapConfig()).toBe(next);
		expect(changes).toMatchObject([{ type: "config" }]);
		expect(store.kind).toBe("module");
		expect(store.temp).toBeNull();
		expect(store.permissions.isGm).toBe(true);
		expect(store.permissions.canCreate("fogReveals")).toBe(true);
	});
});
