import { afterEach, describe, expect, mock, test } from "bun:test";
import type { CharacterDto } from "@cogm/shared";
import { defaultMapConfig } from "@cogm/shared";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

const realApi = await import("../src/lib/api");
const requested: string[] = [];
const npc = (id: string, name: string) =>
	({ id, name, kind: "npc", ruleId: "rule-a", prototypeTokenJson: null }) as unknown as CharacterDto;

mock.module("@/lib/api", () => ({
	...realApi,
	fetchAllPages: async (path: string) => {
		requested.push(path);
		return path.startsWith("/gm/modules/")
			? [npc("n-orc", "兽人")]
			: [npc("n-orc", "兽人"), npc("n-rat", "巨鼠")];
	},
}));

const { TypedEmitter } = await import("../src/features/map/engine/emitter");
const { createModuleMapHost } = await import("../src/features/map/host/module-host");
const { ModuleHandoutList } = await import("../src/features/map/host/module-host");
const { ModuleSceneDocStore } = await import("../src/features/map/store/module-scene-doc-store");
const { MapToolbar } = await import("../src/features/map/toolbar/map-toolbar");

const TEMPLATE_SNAPSHOT = { shape: "circle" } as const;

afterEach(() => {
	cleanup();
	requested.length = 0;
});

/** 模组编辑器里的工具栏：模组存储 + 模组宿主 + 经 `capabilities.saveConfig` 走 REST 的保存 */
function moduleSession() {
	const patches: Array<{ path: string; body: { map: ReturnType<typeof defaultMapConfig> } }> = [];
	const request = async (path: string, init?: RequestInit) => {
		patches.push({ path, body: JSON.parse(String(init?.body)) });
		return {};
	};
	const store = new ModuleSceneDocStore({
		sceneId: "scene-1",
		name: "洞穴",
		config: defaultMapConfig(),
		request: request as never,
	});
	const host = createModuleMapHost({
		moduleId: "module-1",
		ruleId: "rule-a",
		sceneId: "scene-1",
		store,
		handouts: new ModuleHandoutList("module-1", (async () => []) as never),
		request: request as never,
	});
	const engine = {
		events: new TypedEmitter(),
		toolMode: "select",
		setToolMode: () => undefined,
		getSelection: () => [] as string[],
		getView: () => ({ center: { x: 765.5, y: 411 }, scale: 1.25 }),
		setSelection: () => undefined,
		getHiddenLayers: () => [] as string[],
		setLayerVisible: () => undefined,
		get config() {
			return store.getMapConfig();
		},
		colors: { resolveVar: () => ({ color: 0x336699, alpha: 1 }) },
	};
	const session = {
		engine,
		store,
		host,
		selectSettings: { boxMode: false, subscribe: () => () => undefined, setBoxMode: () => undefined },
		measure: {
			templates: { subscribe: () => () => undefined, getSnapshot: () => TEMPLATE_SNAPSHOT },
		},
		sceneTools: {},
	} as never;
	return {
		session,
		store,
		patches,
		capabilities: {
			saveConfig: (config: ReturnType<typeof defaultMapConfig>) =>
				host.config.save(store, config),
		},
	};
}

function names(view: ReturnType<typeof render>): string[] {
	return view.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? "");
}

describe("MapToolbar inside the module editor", () => {
	test("has the editing tools and place / scene entries but no ping (no temp channel)", () => {
		const { session, capabilities } = moduleSession();
		const view = render(<MapToolbar session={session} variant="rail" capabilities={capabilities} />);
		fireEvent.click(view.getByRole("button", { name: "更多工具" }));
		const labels = names(view);
		for (const name of ["贴图", "笔记", "迷雾", "场景设置", "放置 token"]) {
			expect(labels).toContain(name);
		}
		expect(labels).not.toContain("指向提示");
	});

	test("the place panel uses the module adapter: module NPCs on top, no session characters", async () => {
		const { session, capabilities } = moduleSession();
		const view = render(<MapToolbar session={session} variant="rail" capabilities={capabilities} />);
		fireEvent.click(view.getByRole("button", { name: "放置 token" }));
		await waitFor(() => expect(view.queryByText("巨鼠")).not.toBeNull());
		const headings = view.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);
		expect(headings).toEqual(["本模组 NPC", "NPC 资料库"]);
		expect(view.queryByText("团内人物")).toBeNull();
		expect(requested).toContain("/gm/modules/module-1/characters");
	});

	test("scene settings save through the module REST API instead of the session command", async () => {
		const { session, store, patches, capabilities } = moduleSession();
		const view = render(<MapToolbar session={session} variant="rail" capabilities={capabilities} />);
		fireEvent.click(view.getByRole("button", { name: "更多工具" }));
		fireEvent.click(view.getByRole("button", { name: "场景设置" }));
		// 提示语说的是保存到模组，而不是团内的「不回写模组」
		expect(view.queryByText(/保存到模组里的这张地图/)).not.toBeNull();
		expect(view.queryByText(/不回写模组/)).toBeNull();
		// 格子大小（像素） +10（步进按钮用键盘触发）；面板停手后才提交
		fireEvent.keyDown(view.getByRole("button", { name: "格子大小（像素） +10" }), { key: "Enter" });
		await waitFor(() => expect(patches).toHaveLength(1), { timeout: 2000 });
		expect(patches[0]?.path).toBe("/gm/modules/scenes/scene-1");
		expect(patches[0]?.body.map.grid.size).toBe(110);
		// 保存的同时本地存储已经生效（引擎据此重绘网格）
		expect(store.getMapConfig()?.grid.size).toBe(110);
	});

	test("GM 保存并清除初始视角，不改变网格和其他场景配置", async () => {
		const { session, store, patches, capabilities } = moduleSession();
		const before = store.getMapConfig();
		if (!before) throw new Error("Missing map configuration");
		const view = render(<MapToolbar session={session} variant="rail" capabilities={capabilities} />);
		fireEvent.click(view.getByRole("button", { name: "更多工具" }));
		fireEvent.click(view.getByRole("button", { name: "场景设置" }));
		expect(patches).toHaveLength(0);
		fireEvent.click(view.getByRole("button", { name: "保存当前视角" }));
		await waitFor(() => expect(patches).toHaveLength(1));
		expect(patches[0]?.body.map).toEqual({
			...before, initialView: { x: 765.5, y: 411, scale: 1.25 },
		});
		fireEvent.click(view.getByRole("button", { name: "恢复自适应" }));
		await waitFor(() => expect(patches).toHaveLength(2));
		expect(patches[1]?.body.map).toEqual(before);
		expect(view.getByText("自动适应整张地图")).toBeTruthy();
	});
});
