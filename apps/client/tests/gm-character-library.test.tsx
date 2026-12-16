import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { GmCharacterLibraryItemDto } from "@cogm/shared";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, waitFor, within } from "@testing-library/react";
import { LibraryFolders } from "../src/features/gm-characters/library-sidebar";
import { Route as CharactersRoute } from "../src/routes/gm/characters";
import "../src/themes/runtime/bootstrap";

const gmItem: GmCharacterLibraryItemDto = {
	id: "gm-npc",
	name: "白川",
	kind: "npc",
	ruleId: "coc7e",
	ownerKind: "gm",
	ownerName: null,
	ownedByMe: true,
	modules: [],
	portraitAssetId: null,
	expressionCount: 0,
	updatedAt: Date.now(),
};
const playerItem: GmCharacterLibraryItemDto = {
	...gmItem,
	id: "player-pc",
	name: "林夏",
	kind: "pc",
	ownerKind: "pl",
	ownerName: "阿岚",
	ownedByMe: false,
	modules: [{ id: "fog", name: "雾港来信" }],
	portraitAssetId: "pic",
	expressionCount: 1,
};

const matchMedia = window.matchMedia;

beforeEach(() => {
	spyOn(globalThis, "fetch").mockImplementation(
		Object.assign(
			async (url: RequestInfo | URL) => {
				const path = String(url);
				if (path.includes("/gm/characters/library?")) {
					return Response.json({
						items: [gmItem, playerItem],
						nextCursor: null,
						total: 2,
						facets: {
							rules: [{ ruleId: gmItem.ruleId, count: 2 }],
							all: 2,
							kinds: { pc: 1, npc: 1 },
							owners: { gm: 1, pl: 1 },
							modules: [{ ...playerItem.modules[0], count: 1 }],
							unlinked: 1,
						},
					});
				}
				if (path.includes("/gm/characters/")) {
					const item = path.endsWith(playerItem.id) ? playerItem : gmItem;
					return Response.json({ ...item, sheetJson: "{}", portraits: [] });
				}
				return Response.json({ gmThemeId: null });
			},
			{ preconnect: fetch.preconnect },
		),
	);
});

afterEach(() => {
	window.matchMedia = matchMedia;
	mock.restore();
});

function renderLibrary(search = "", desktop = true) {
	window.matchMedia = (query) => ({
		media: query,
		matches: desktop && query.includes("1024"),
		onchange: null,
		addEventListener() {},
		removeEventListener() {},
		addListener() {},
		removeListener() {},
		dispatchEvent: () => false,
	});
	const root = createRootRoute();
	const route = createRoute({
		getParentRoute: () => root,
		path: "/gm/characters",
		validateSearch: CharactersRoute.options.validateSearch,
		component: CharactersRoute.options.component,
	});
	const router = createRouter({
		routeTree: root.addChildren([route]),
		history: createMemoryHistory({
			initialEntries: [`/gm/characters?rule=${gmItem.ruleId}${search}`],
		}),
	});
	return { ...render(<RouterProvider router={router} />), router };
}

test("desktop previews the first row and supports keyboard selection without editing player characters", async () => {
	const view = renderLibrary();
	await view.findByRole("article", { name: gmItem.name });
	expect(view.getByRole("button", { name: "编辑人物卡" })).toBeTruthy();
	fireEvent.keyDown(window, { key: "ArrowDown" });
	const player = await view.findByRole("article", { name: playerItem.name });
	expect(
		within(player).getByRole("button", { name: "查看人物卡" }),
	).toBeTruthy();
	expect(within(player).queryByRole("button", { name: /更多操作/ })).toBeNull();
	expect(view.router.state.location.search.sel).toBe(playerItem.id);
	fireEvent.keyDown(window, { key: "/" });
	expect(document.activeElement).toBe(view.getByRole("searchbox"));
	fireEvent.keyDown(view.getByRole("searchbox"), { key: "ArrowUp" });
	expect(view.router.state.location.search.sel).toBe(playerItem.id);
});

test("wall preview and arrow keys follow portrait groups, with selection retained on return to the list", async () => {
	const view = renderLibrary("&view=wall");
	await view.findByRole("article", { name: playerItem.name });
	fireEvent.keyDown(window, { key: "ArrowDown" });
	await view.findByRole("article", { name: gmItem.name });
	fireEvent.click(view.getByRole("radio", { name: "列表" }));
	await view.findByRole("table");
	expect(view.router.state.location.search.sel).toBe(gmItem.id);
});

test("mobile deep link opens details, keeps the selection on back and lets the user pick another character", async () => {
	const view = renderLibrary(`&sel=${playerItem.id}&detail=true`, false);
	await view.findByRole("article", { name: playerItem.name });
	fireEvent.click(view.getByRole("button", { name: "人物列表" }));
	const list = await view.findByRole("table");
	expect(view.queryByRole("article")).toBeNull();
	expect(view.router.state.location.search.sel).toBe(playerItem.id);
	expect(view.router.state.location.search.detail).toBeUndefined();
	fireEvent.click(within(list).getByRole("button", { name: /白川/ }));
	await waitFor(() =>
		expect(view.router.state.location.search.detail).toBe(true),
	);
	expect(view.getByRole("article", { name: gmItem.name })).toBeTruthy();
});

test("sidebar shows counts, toggles one filter and clears all folders independently of search", async () => {
	const view = renderLibrary("&module=fog&owner=pl&kind=pc&sel=player-pc&q=林");
	await view.findByRole("article", { name: playerItem.name });
	const sidebar = within(view.getByRole("navigation", { name: "人物筛选" }));
	const kind = sidebar.getByRole("button", { name: /^PC\s*1$/, pressed: true });
	expect(
		sidebar.getByRole("button", { name: /雾港来信\s*1/, pressed: true }),
	).toBeTruthy();
	expect(
		sidebar.getByRole("button", { name: /玩家持有\s*1/, pressed: true }),
	).toBeTruthy();
	fireEvent.click(kind);
	await waitFor(() =>
		expect(view.router.state.location.search.kind).toBeUndefined(),
	);
	expect(view.router.state.location.search.module).toBe("fog");
	expect(view.router.state.location.search.owner).toBe("pl");
	expect(view.router.state.location.search.sel).toBeUndefined();
	fireEvent.click(sidebar.getByRole("button", { name: /全部人物\s*2/ }));
	await waitFor(() =>
		expect(view.router.state.location.search.owner).toBeUndefined(),
	);
	expect(view.router.state.location.search.module).toBeUndefined();
	expect(view.router.state.location.search.q).toBe("林");
	expect(
		sidebar.getByRole("button", { name: /全部人物/, pressed: true }),
	).toBeTruthy();
});

test("module lookup narrows a long sidebar without changing the current character filters", () => {
	const modules = Array.from({ length: 12 }, (_, index) => ({
		id: String(index),
		name: `卷宗 ${index + 1}`,
		count: 1,
	}));
	const change = mock(() => {});
	const view = render(
		<LibraryFolders
			facets={{
				rules: [{ ruleId: gmItem.ruleId, count: 12 }],
				all: 12,
				kinds: { pc: 12, npc: 0 },
				owners: { gm: 12, pl: 0 },
				modules,
				unlinked: 0,
			}}
			ruleTotal={12}
			state={{ kind: "pc" }}
			onChange={change}
		/>,
	);
	const lookup = view.getByRole("searchbox", { name: "搜索模组" });
	fireEvent.input(lookup, { target: { value: "卷宗 12" } });
	expect(view.getAllByRole("button", { name: /卷宗/ })).toHaveLength(1);
	expect(change).not.toHaveBeenCalled();
	fireEvent.click(view.getByRole("button", { name: /卷宗 12/ }));
	expect(change).toHaveBeenCalledWith({ kind: "pc", module: "11" });
	fireEvent.keyDown(lookup, { key: "Escape" });
	expect(view.getAllByRole("button", { name: /卷宗/ })).toHaveLength(12);
});
