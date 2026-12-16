import { afterEach, describe, expect, mock, test } from "bun:test";
import type { CharacterDto, SnapshotCharacter } from "@cogm/shared";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";

import type { MapSession } from "../src/features/map/map-session";
import { tokenDropHandlers } from "../src/features/map/placement/token-drag";
import { TOKEN_SOURCE_MIME } from "../src/features/map/tokens/placement-actions";

const realApi = await import("../src/lib/api");
const requested: string[] = [];

function npc(id: string, name: string, ruleId = "rule-a"): CharacterDto {
	return { id, name, kind: "npc", ruleId, prototypeTokenJson: null } as unknown as CharacterDto;
}

const LIBRARY = [
	npc("n-goblin", "地精"),
	npc("n-orc", "兽人"),
	npc("n-dragon", "龙"),
	npc("n-other-rule", "别的规则", "rule-b"),
	{ id: "p-hero", name: "勇者", kind: "pc", ruleId: "rule-a" } as unknown as CharacterDto,
];

mock.module("@/lib/api", () => ({
	...realApi,
	fetchAllPages: async (path: string) => {
		requested.push(path);
		if (path.startsWith("/gm/modules/")) {
			return [npc("n-orc", "兽人")];
		}
		return LIBRARY;
	},
}));

const { TokenPlacementPanel } = await import(
	"../src/features/map/placement/token-placement-panel"
);
const { createSessionMapHost } = await import("../src/features/map/host/session-host");
const { createModuleMapHost, ModuleHandoutList } = await import(
	"../src/features/map/host/module-host"
);
const { EMPTY_LIST } = await import("../src/features/map/host/types");
const { ModuleSceneDocStore } = await import(
	"../src/features/map/store/module-scene-doc-store"
);
const { defaultMapConfig } = await import("@cogm/shared");

afterEach(() => {
	cleanup();
	requested.length = 0;
});

function fakeSession(host: ReturnType<typeof createSessionMapHost>, tokens: unknown[] = []) {
	return {
		host,
		store: {
			getDocs: () => tokens,
			subscribe: () => () => {},
		},
	} as never;
}

describe("TokenPlacementPanel takes its sources from the host", () => {
	test("session host lists session characters and the NPC library", async () => {
		const character = {
			characterId: "c-1",
			name: "调查员",
			kind: "pc",
			portraits: [],
			claim: null,
		} as unknown as SnapshotCharacter;
		const state = {
			ruleId: "rule-a",
			characters: [character],
			catalogHandouts: [],
			handouts: [],
		};
		const play = { getState: () => state, subscribe: () => () => {} };
		const host = createSessionMapHost(play as never);
		const view = render(<TokenPlacementPanel session={fakeSession(host)} />);

		await waitFor(() => expect(view.queryByText("地精")).not.toBeNull());
		expect(view.queryByText("团内人物")).not.toBeNull();
		expect(view.queryByText("调查员")).not.toBeNull();
		expect(view.queryByText("NPC 资料库")).not.toBeNull();
		expect(view.queryByText("本模组 NPC")).toBeNull();
		// 只列同规则的 NPC，不列 PC 与别的规则
		expect(view.queryByText("别的规则")).toBeNull();
		expect(view.queryByText("勇者")).toBeNull();
		// 团内不向模组接口取数据
		expect(requested).toEqual(["/gm/characters"]);
	});

	test("module host drops session characters and puts the module's NPCs first", async () => {
		const store = new ModuleSceneDocStore({
			sceneId: "scene-1",
			name: "洞穴",
			config: defaultMapConfig(),
		});
		const host = createModuleMapHost({
			moduleId: "module-1",
			ruleId: "rule-a",
			sceneId: "scene-1",
			store,
			handouts: new ModuleHandoutList("module-1", (async () => []) as never),
		});
		const tokens = [{ id: "t-1", characterId: "n-orc", linked: false }];
		const view = render(
			<TokenPlacementPanel session={fakeSession(host as never, tokens)} />,
		);

		await waitFor(() => expect(view.queryByText("地精")).not.toBeNull());
		expect(view.queryByText("团内人物")).toBeNull();
		const headings = view.getAllByRole("heading", { level: 3 }).map((node) => node.textContent);
		expect(headings).toEqual(["本模组 NPC", "NPC 资料库"]);
		// 本模组的兽人在上面一组，并标出已经放在模板里
		expect(view.queryAllByText("兽人")).toHaveLength(1);
		expect(view.queryByText("已在地图上")).not.toBeNull();
		expect(requested).toContain("/gm/modules/module-1/characters");
		expect(requested).toContain("/gm/characters");
		expect(host.characters).toBe(EMPTY_LIST);
	});
});

function renderPlacement() {
	const store = {
		getDocs: () => [],
		getDoc: (_: string, id: string) => id === "created" ? { id } : undefined,
		subscribe: () => () => {},
		getSceneId: () => "map",
		permissions: { isGm: true },
		create: mock(async (_collection: string, _docs: unknown[]) => ["created"]),
	};
	const engine = {
		getView: () => ({ center: { x: 555, y: 850 } }),
		config: defaultMapConfig(),
		canvasBounds: { x: 0, y: 0, width: 2000, height: 1500 },
		clientToScene: (x: number, y: number) => ({ x: x - 20, y: y - 100 }),
		setToolMode: mock(() => {}),
		setSelection: mock(() => {}),
		canvas: { focus: mock(() => {}) },
	};
	const session = {
		engine,
		store,
		host: { kind: "module", tokens: {}, getRuleId: () => "rule-a" },
	} as unknown as MapSession;
	const onPlaced = mock(() => {});
	const view = render(
		<>
			<TokenPlacementPanel session={session} onPlaced={onPlaced} />
			<div data-testid="canvas" {...tokenDropHandlers(session)} />
		</>,
	);
	return { view, store, engine, onPlaced, canvas: view.getByTestId("canvas") };
}

function dragEvent(type: string, transfer: DataTransfer) {
	return Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
		dataTransfer: transfer, clientX: 353, clientY: 544, shiftKey: true,
	});
}

describe("人物目录", () => {
	test("筛选后整行按钮可放到视野中央，成功后交还画布焦点", async () => {
		const { view, store, engine, onPlaced } = renderPlacement();
		await view.findByRole("button", { name: "放置 地精" });
		const search = view.getByRole("searchbox", { name: "搜索名称" });
		fireEvent.input(search, { target: { value: "不存在" } });
		expect(view.queryByText("没有匹配的人物")).toBeTruthy();
		fireEvent.input(search, { target: { value: " 兽 " } });
		expect(view.queryByText("地精")).toBeNull();
		fireEvent.click(view.getByRole("button", { name: "放置 兽人" }));
		await waitFor(() => expect(onPlaced).toHaveBeenCalledTimes(1));
		expect(store.create.mock.calls[0]?.[1][0]).toMatchObject({
			spawn: { characterId: "n-orc" }, x: 500, y: 800,
		});
		expect(engine.setSelection).toHaveBeenCalledWith(["created"]);
		expect(engine.canvas.focus).toHaveBeenCalledTimes(1);
	});

	test("原生拖放在画布上换算落点，Shift 保留精确位置，同一次拖动只放一次", async () => {
		const { view, store, canvas, onPlaced } = renderPlacement();
		const row = await view.findByRole("button", { name: "放置 地精" });
		expect(row.getAttribute("draggable")).toBe("true");
		const transfer = new DataTransfer();
		fireEvent(row, dragEvent("dragstart", transfer));
		expect(transfer.types).toContain(TOKEN_SOURCE_MIME);
		expect(transfer.effectAllowed).toBe("copy");
		expect(fireEvent(canvas, dragEvent("dragover", transfer))).toBe(false);
		fireEvent(canvas, dragEvent("drop", transfer));
		fireEvent(canvas, dragEvent("drop", transfer));
		await waitFor(() => expect(onPlaced).toHaveBeenCalledTimes(1));
		expect(store.create).toHaveBeenCalledTimes(1);
		expect(store.create.mock.calls[0]?.[1][0]).toMatchObject({
			spawn: { characterId: "n-goblin" }, x: 283, y: 394,
		});
	});

	test("忽略外来拖放、跨场景拖放、失去 GM 权限和已取消的拖放", async () => {
		const { view, store, canvas } = renderPlacement();
		const row = await view.findByRole("button", { name: "放置 地精" });
		const transfer = new DataTransfer();
		transfer.setData(TOKEN_SOURCE_MIME, "external");
		fireEvent(canvas, dragEvent("drop", transfer));
		fireEvent(row, dragEvent("dragstart", transfer));
		store.getSceneId = () => "different";
		fireEvent(canvas, dragEvent("drop", transfer));
		store.getSceneId = () => "map";
		store.permissions.isGm = false;
		fireEvent(canvas, dragEvent("drop", transfer));
		fireEvent(row, dragEvent("dragend", transfer));
		store.permissions.isGm = true;
		fireEvent(canvas, dragEvent("drop", transfer));
		expect(store.create).not.toHaveBeenCalled();
	});
});
