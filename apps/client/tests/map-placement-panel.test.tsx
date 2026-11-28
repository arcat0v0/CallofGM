import { afterEach, describe, expect, mock, test } from "bun:test";
import type { CharacterDto, SnapshotCharacter } from "@cogm/shared";
import { cleanup, render, waitFor } from "@testing-library/react";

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
