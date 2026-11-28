import { describe, expect, mock, test } from "bun:test";
import {
	type CatalogHandoutDto,
	defaultMapConfig,
	type GrantedHandoutDto,
	type SnapshotCharacter,
} from "@cogm/shared";

const sent: Array<{ type: string; payload: unknown }> = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd-1";
	},
	sendSessionMapTemp: () => true,
}));
const { withFogEnabled, setFogEnabled } = await import(
	"../src/features/map/fog/fog-actions"
);
const {
	createModuleConfigAdapter,
	createModuleEnvironment,
	createModuleMapHost,
	createModuleSceneToolsDeps,
	ModuleHandoutList,
} = await import("../src/features/map/host/module-host");
const { createSessionEnvironment, createSessionMapHost } = await import(
	"../src/features/map/host/session-host"
);
const { settleMapCommand } = await import("../src/stores/play/slices/map-slice");
const { EMPTY_LIST, selectorList } = await import("../src/features/map/host/types");
const { ModuleSceneDocStore } = await import(
	"../src/features/map/store/module-scene-doc-store"
);

interface FakePlayState {
	ruleId: string | null;
	characters: SnapshotCharacter[];
	catalogHandouts: CatalogHandoutDto[];
	handouts: GrantedHandoutDto[];
}

/** 最小的 play store 替身：`getState` / `subscribe(state, previous)` */
function fakePlay(initial: Partial<FakePlayState> = {}) {
	let state: FakePlayState = {
		ruleId: "rule-a",
		characters: [],
		catalogHandouts: [],
		handouts: [],
		...initial,
	};
	const listeners = new Set<(state: FakePlayState, previous: FakePlayState) => void>();
	return {
		getState: () => state,
		subscribe: (listener: (state: FakePlayState, previous: FakePlayState) => void) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		set(patch: Partial<FakePlayState>) {
			const previous = state;
			state = { ...state, ...patch };
			for (const listener of [...listeners]) {
				listener(state, previous);
			}
		},
	};
}

const handout = (id: string, title: string) =>
	({ id, title, content: "", imageAssetId: null }) as unknown as CatalogHandoutDto;
const character = (id: string) => ({ characterId: id }) as unknown as SnapshotCharacter;

describe("session host reads from the play store", () => {
	test("exposes rule, characters and handouts and notifies only on relevant changes", () => {
		const play = fakePlay({ ruleId: "rule-a", catalogHandouts: [handout("h1", "地图线索")] });
		const host = createSessionMapHost(play as never);
		expect(host.kind).toBe("session");
		expect(host.getRuleId()).toBe("rule-a");
		expect(host.handouts.catalog.get().map((item) => item.title)).toEqual(["地图线索"]);
		expect(host.tokens.moduleId).toBeNull();
		expect(host.tokens.sessionCharacters).not.toBeNull();

		let calls = 0;
		const off = host.characters.subscribe(() => {
			calls += 1;
		});
		play.set({ handouts: [] });
		expect(calls).toBe(0);
		play.set({ characters: [character("c1")] });
		expect(calls).toBe(1);
		expect(host.characters.get()).toHaveLength(1);
		off();
		play.set({ characters: [] });
		expect(calls).toBe(1);
	});

	test("the session environment wires the play store characters into token rendering", () => {
		const play = fakePlay({ characters: [character("c1")] });
		const env = createSessionEnvironment(play as never);
		expect(env.host.kind).toBe("session");
		expect(env.characters).not.toBeNull();
		expect(env.extensions).toBeUndefined();
		expect(env.sceneTools.shareCursors).toBeInstanceOf(Function);
	});
});

describe("module host has no session data", () => {
	function moduleHost(options: { request?: (path: string, init?: RequestInit) => Promise<unknown> } = {}) {
		const store = new ModuleSceneDocStore({
			sceneId: "scene-1",
			name: "洞穴",
			config: defaultMapConfig(),
			request: (options.request ?? (async () => ({}))) as never,
		});
		const handouts = new ModuleHandoutList("module-1", (async () => [
			handout("h1", "模组情报"),
		]) as never);
		const host = createModuleMapHost({
			moduleId: "module-1",
			ruleId: "rule-b",
			sceneId: "scene-1",
			store,
			handouts,
			...(options.request ? { request: options.request as never } : {}),
		});
		return { store, handouts, host };
	}

	test("rule comes from the module, characters and granted handouts are empty", () => {
		const { host } = moduleHost();
		expect(host.kind).toBe("module");
		expect(host.getRuleId()).toBe("rule-b");
		expect(host.characters).toBe(EMPTY_LIST);
		expect(host.handouts.granted).toBe(EMPTY_LIST);
		expect(host.tokens.sessionCharacters).toBeNull();
		expect(host.tokens.moduleId).toBe("module-1");
	});

	test("the handout picker lists the module's handouts after loading", async () => {
		const { host, handouts } = moduleHost();
		expect(host.handouts.catalog.get()).toHaveLength(0);
		let notified = 0;
		host.handouts.catalog.subscribe(() => {
			notified += 1;
		});
		const before = host.handouts.catalog.get();
		await handouts.load();
		expect(notified).toBe(1);
		expect(host.handouts.catalog.get().map((item) => item.title)).toEqual(["模组情报"]);
		// 数据没变化时 get() 返回同一个引用（useSyncExternalStore 不会死循环）
		expect(host.handouts.catalog.get()).toBe(host.handouts.catalog.get());
		expect(before).not.toBe(host.handouts.catalog.get());
	});

	test("scene tool deps treat the editor as a GM without cursor sharing", () => {
		const deps = createModuleSceneToolsDeps();
		expect(deps.shareCursors()).toBe(false);
		expect(deps.ownHolderKey()).toBeNull();
		const viewer = deps.noteViewer.get();
		expect(viewer.isGm).toBe(true);
		expect(viewer.grantedHandoutIds.size).toBe(0);
	});

	test("the module environment hands the prepared store to the canvas", () => {
		const { store, host } = moduleHost();
		const extensions = { tools: [] };
		const env = createModuleEnvironment({ store, host, extensions });
		expect(env.createStore()).toBe(store);
		expect(env.characters).toBeNull();
		expect(env.extensions).toBe(extensions);
	});
});

describe("fog toggle goes through the host config adapter", () => {
	test("module: PATCHes the scene and refreshes the store with the saved config", async () => {
		const calls: Array<{ path: string; init?: RequestInit }> = [];
		const request = async (path: string, init?: RequestInit) => {
			calls.push({ path, init });
			const body = JSON.parse(String(init?.body)) as { map: ReturnType<typeof defaultMapConfig> };
			return { id: "scene-1", map: body.map };
		};
		const store = new ModuleSceneDocStore({
			sceneId: "scene-1",
			name: "洞穴",
			config: defaultMapConfig(),
			request: request as never,
		});
		const changes: string[] = [];
		store.subscribe((change) => changes.push(change.type));
		const host = createModuleMapHost({
			moduleId: "module-1",
			ruleId: "rule-b",
			sceneId: "scene-1",
			store,
			handouts: EMPTY_LIST,
			request: request as never,
		});
		const session = {
			store,
			host,
			engine: { config: store.getMapConfig()! },
		} as never;

		await setFogEnabled(session, true);

		expect(calls).toHaveLength(1);
		expect(calls[0]?.path).toBe("/gm/modules/scenes/scene-1");
		expect(calls[0]?.init?.method).toBe("PATCH");
		expect(store.getMapConfig()?.fog.enabled).toBe(true);
		expect(changes).toContain("config");
	});

	test("session: the config adapter sends scene-map:update with the active scene id", async () => {
		sent.length = 0;
		const host = createSessionMapHost(fakePlay() as never);
		const config = withFogEnabled(defaultMapConfig(), true);
		const saving = host.config.save({ kind: "session", getSceneId: () => "instance-7" } as never, config);
		settleMapCommand("cmd-1", { ok: true, payload: {} });
		await saving;
		expect(sent).toEqual([
			{ type: "scene-map:update", payload: { sceneId: "instance-7", map: config } },
		]);
		await expect(
			host.config.save({ kind: "session", getSceneId: () => null } as never, config),
		).rejects.toThrow();
	});

	test("module: a failed save rolls the store back unless newer edits arrived meanwhile", async () => {
		const original = defaultMapConfig();
		const store = new ModuleSceneDocStore({
			sceneId: "scene-9",
			name: "洞穴",
			config: original,
		});
		let fail = true;
		const adapter = createModuleConfigAdapter("scene-9", store, (async () => {
			if (fail) {
				throw new Error("boom");
			}
			return {};
		}) as never);

		const grown = { ...original, grid: { ...original.grid, size: 140 } };
		await expect(adapter.save({} as never, grown)).rejects.toThrow("boom");
		expect(store.getMapConfig()).toBe(original);

		// 保存期间又有更新的修改：失败也不回滚，避免吞掉用户刚改的内容
		const first = { ...original, grid: { ...original.grid, size: 150 } };
		const newer = { ...original, grid: { ...original.grid, size: 160 } };
		const failing = adapter.save({} as never, first);
		store.setMapConfig(newer);
		await expect(failing).rejects.toThrow("boom");
		expect(store.getMapConfig()).toBe(newer);

		fail = false;
		const saved = { ...original, fog: { enabled: true } };
		await adapter.save({} as never, saved);
		expect(store.getMapConfig()).toBe(saved);
	});
});

describe("selectorList", () => {
	test("only notifies when the selected slice changes identity", () => {
		const play = fakePlay();
		const list = selectorList(play, (state) => state.handouts);
		let calls = 0;
		list.subscribe(() => {
			calls += 1;
		});
		play.set({ characters: [character("x")] });
		expect(calls).toBe(0);
		play.set({ handouts: [] });
		expect(calls).toBe(1);
	});
});
