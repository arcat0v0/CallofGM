import { afterEach, expect, test } from "bun:test";
import { defaultMapConfig, SnapshotCharacter, TokenData } from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import { createSessionMapHost } from "../src/features/map/host/session-host";
import { TokenHudHost } from "../src/features/map/hud/token-hud-host";
import { MapSessionProvider, type MapSession } from "../src/features/map/map-session";
import {
	createScenePermissions,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { usePlayStore } from "../src/stores/play-store";

const originalMatchMedia = window.matchMedia;
afterEach(() => {
	cleanup();
	window.matchMedia = originalMatchMedia;
	usePlayStore.setState({ characters: [] });
});

function character(id: string, sheet: unknown = {}, kind = "pc") {
	return SnapshotCharacter.parse({
		characterId: id,
		name: "人物" + id,
		kind,
		sheet,
		ruleId: "test",
		state: null,
		currentExpressionKey: null,
		claim: null,
	});
}

function mount(isGm = true) {
	const events = new TypedEmitter<MapEngineEvents>();
	const changes = new Set<(change: SceneDocStoreChange) => void>();
	const updates: unknown[] = [];
	const tokens = ["A", "B", "C", "D"].map((id, index) => ({
		...TokenData.parse({
			x: 100 + index * 100, y: 100, name: "棋子" + id,
			characterId: id, ownerUserIds: index ? [] : ["player"], rotation: index * 90,
		}),
		id, hidden: false,
	}));
	usePlayStore.setState({
		characters: [character("A"), character("B"), character("C", null, "npc")],
	});
	let selection = ["A"];
	let targets = ["C"];
	function select(ids: string[]) {
		selection = ids;
		events.emit("selection", { ids });
	}
	const session = {
		engine: {
			events,
			toolMode: "select",
			config: defaultMapConfig(),
			getSelection: () => selection,
			setSelection: select,
			getTargets: () => targets,
			setTargets: (ids: string[]) => {
				targets = ids;
				events.emit("targets", { ids });
			},
			viewInfo: () => ({
				screen: { width: 800, height: 600 },
				view: { center: { x: 200, y: 100 }, scale: 1 },
			}),
		},
		store: {
			getDoc: (_collection: string, id: string) => tokens.find((token) => token.id === id),
			getDocs: () => tokens,
			subscribe: (listener: (change: SceneDocStoreChange) => void) => {
				changes.add(listener);
				return () => changes.delete(listener);
			},
			update: async (_collection: string, patches: unknown) => updates.push(patches),
			permissions: createScenePermissions(
				{ isGm, userId: "player", seatRole: isGm ? null : "pc", characterId: null },
				{ allowPlayerDrawings: true },
			),
		},
		host: createSessionMapHost(),
	} as unknown as MapSession;

	const view = render(
		<MapSessionProvider value={session}>
			<TokenHudHost />
		</MapSessionProvider>,
	);
	function open(tokenId: string, action: "properties" | "sheet") {
		act(() => {
			select([tokenId]);
			events.emit("token-open", { tokenId, action });
		});
	}
	function remove(id: string) {
		act(() => {
			tokens.splice(tokens.findIndex((token) => token.id === id), 1);
			for (const listener of changes) {
				listener({ type: "docs", collection: "tokens", added: [], updated: [], removedIds: [id] });
			}
		});
	}
	return { view, session, events, select, open, remove, updates };
}

test("桌面默认只有操作条，展开和收起保留选择，焦点回到属性按钮", () => {
	const { view, session } = mount();
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	expect(view.queryByLabelText("删除 token")).toBeNull();
	expect(view.getByLabelText("打开人物卡")).toBeTruthy();
	expect(view.getByLabelText("编辑人物状态")).toBeTruthy();
	fireEvent.click(view.getByRole("button", { name: "属性" }));
	expect(view.getByLabelText("Token 属性")).toBeTruthy();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	expect(view.getByLabelText("视野与光照")).toBeTruthy();
	expect(view.getByLabelText("删除 token")).toBeTruthy();
	expect(view.getByRole("tab", { name: "显示" })).toBeTruthy();
	fireEvent.click(view.getByLabelText("收起属性"));
	expect(document.activeElement).toBe(view.getByRole("button", { name: "属性" }));
	expect(session.engine.getSelection()).toEqual(["A"]);
	fireEvent.click(view.getByRole("button", { name: "属性" }));
	fireEvent.keyDown(view.getByLabelText("收起属性"), { key: "Escape" });
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
	fireEvent.keyDown(document.activeElement!, { key: "Escape" });
	expect(session.engine.getSelection()).toEqual([]);
	expect(view.queryByLabelText("棋子操作")).toBeNull();
});

test("右键同步换选打开指定属性，换选、拖动、切工具和删除不残留", () => {
	const { view, events, select, open, remove } = mount();
	open("B", "properties");
	expect(view.getByText("棋子B")).toBeTruthy();
	act(() => select(["A"]));
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	open("A", "properties");
	act(() => events.emit("token-dragging", { active: true }));
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	expect(events.listenerCount("viewport")).toBe(0);
	act(() => events.emit("token-dragging", { active: false }));
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
	open("B", "properties");
	act(() => events.emit("tool", { mode: "ruler" }));
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	act(() => events.emit("tool", { mode: "select" }));
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
	open("B", "properties");
	remove("B");
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	view.unmount();
	expect(events.listenerCount()).toBe(0);
});

test("多选批量设目标，属性以最后选中的棋子为准，指定目标右键只改该棋子", () => {
	const { view, select, session, events, updates } = mount();
	act(() => select(["B", "A"]));
	expect(view.getByText("已选 2 个 token")).toBeTruthy();
	expect(view.queryByLabelText("打开人物卡")).toBeNull();
	expect(view.queryByLabelText("编辑人物状态")).toBeNull();
	fireEvent.click(view.getByLabelText("设为目标"));
	expect(session.engine.getTargets()).toEqual(["C", "B", "A"]);
	fireEvent.click(view.getByLabelText("取消目标"));
	expect(session.engine.getTargets()).toEqual(["C"]);
	fireEvent.click(view.getByLabelText("顺时针转 45 度"));
	expect(updates.pop()).toEqual([{ id: "B", rotation: 135 }, { id: "A", rotation: 45 }]);
	fireEvent.click(view.getByRole("button", { name: "属性" }));
	expect(view.getByText("修改会应用到所有选中的 token")).toBeTruthy();
	expect((view.getByLabelText("旋转（度）") as HTMLInputElement).value).toBe("0");
	act(() => events.emit("token-open", { tokenId: "B", action: "properties" }));
	expect(view.getByText("棋子B")).toBeTruthy();
	fireEvent.click(view.getByLabelText("顺时针转 45 度"));
	expect(updates).toEqual([[{ id: "B", rotation: 135 }]]);
});

test("玩家旋转限于己方，属性不泄露仅所有者名牌或 GM 控件", () => {
	const { view, open, updates } = mount(false);
	fireEvent.click(view.getByLabelText("顺时针转 45 度"));
	expect(updates).toEqual([[{ id: "A", rotation: 45 }]]);
	open("B", "properties");
	expect(view.queryByText("棋子B")).toBeNull();
	expect(view.queryByLabelText("编辑人物状态")).toBeNull();
	expect(view.queryByLabelText("删除 token")).toBeNull();
	expect(view.queryByLabelText("视野与光照")).toBeNull();
	expect((view.getByLabelText("顺时针转 45 度") as HTMLButtonElement).disabled).toBe(true);
	fireEvent.click(view.getByLabelText("顺时针转 45 度"));
	expect(updates).toHaveLength(1);
});

test("右键人物卡以事件目标为准，权限撤回、缺卡和失配都不能回退到第一张卡", () => {
	const { view, events, open } = mount(false);
	open("B", "sheet");
	expect(view.getByRole("dialog", { name: "人物B" })).toBeTruthy();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	act(() => usePlayStore.setState({ characters: [character("A"), character("B", null)] }));
	expect(view.queryByRole("dialog")).toBeNull();
	expect(view.queryByLabelText("打开人物卡")).toBeNull();
	open("B", "sheet");
	expect(view.queryByRole("dialog")).toBeNull();
	open("C", "sheet");
	expect(view.queryByRole("dialog")).toBeNull();
	open("D", "sheet");
	expect(view.queryByRole("dialog")).toBeNull();
	act(() => events.emit("token-open", { tokenId: "A", action: "sheet" }));
	expect(view.queryByRole("dialog")).toBeNull();
});

test("长按只显示环形菜单，触屏不自动展开，人物卡与菜单互斥", () => {
	window.matchMedia = (query) => {
		const media = originalMatchMedia.call(window, query);
		if (query === "(pointer: coarse)") Object.defineProperty(media, "matches", { value: true });
		return media;
	};
	const { view, events } = mount();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	act(() => events.emit("token-menu", { tokenId: "A", screen: { x: 50, y: 50 } }));
	expect(view.getByRole("menu", { name: "Token 快捷菜单" })).toBeTruthy();
	fireEvent.click(view.getByLabelText("打开人物卡"));
	expect(view.queryByRole("menu")).toBeNull();
	expect(view.getByRole("dialog", { name: "人物A" })).toBeTruthy();
});

test("混合指针设备长按时不重复显示桌面操作条", () => {
	const { view, events } = mount();
	act(() => events.emit("token-menu", { tokenId: "A", screen: { x: 50, y: 50 } }));
	expect(view.getByRole("menu")).toBeTruthy();
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	fireEvent.keyDown(window, { key: "Escape" });
	expect(view.queryByRole("menu")).toBeNull();
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
});

test("旧 engine 已销毁时不订阅也不读 viewInfo，切换到新会话后恢复正常且不破坏 hook 顺序", () => {
	let destroyed = true;
	let viewInfoCalls = 0;
	const staleEvents = new TypedEmitter<MapEngineEvents>();
	const staleTokens = [
		{
			...TokenData.parse({ x: 100, y: 100, name: "旧棋子", characterId: "A" }),
			id: "A",
			hidden: false,
		},
	];
	const staleSelection = ["A"];
	const staleTargets: string[] = [];
	const staleSession = {
		engine: {
			events: staleEvents,
			get isDestroyed() {
				return destroyed;
			},
			toolMode: "select",
			config: defaultMapConfig(),
			getSelection: () => staleSelection,
			setSelection: () => undefined,
			getTargets: () => staleTargets,
			setTargets: () => undefined,
			viewInfo: () => {
				viewInfoCalls += 1;
				if (destroyed) {
					throw new TypeError("Cannot read properties of null (reading 'x')");
				}
				return {
					screen: { width: 800, height: 600 },
					view: { center: { x: 200, y: 100 }, scale: 1 },
				};
			},
		},
		store: {
			getDoc: (_collection: string, id: string) =>
				staleTokens.find((token) => token.id === id),
			getDocs: () => staleTokens,
			subscribe: () => () => undefined,
			update: async () => undefined,
			permissions: createScenePermissions(
				{ isGm: true, userId: "gm", seatRole: null, characterId: null },
				{ allowPlayerDrawings: true },
			),
		},
		host: createSessionMapHost(),
	} as unknown as MapSession;

	const view = render(
		<MapSessionProvider value={staleSession}>
			<TokenHudHost />
		</MapSessionProvider>,
	);
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	expect(viewInfoCalls).toBe(0);
	expect(staleEvents.listenerCount()).toBe(0);

	// 切换到新会话：hook 顺序稳定，HUD 正常挂载与读取视口
	const freshEvents = new TypedEmitter<MapEngineEvents>();
	let freshViewInfoCalls = 0;
	let freshDestroyed = false;
	const freshSession = {
		...staleSession,
		engine: {
			...staleSession.engine,
			events: freshEvents,
			get isDestroyed() {
				return freshDestroyed;
			},
			viewInfo: () => {
				freshViewInfoCalls += 1;
				if (freshDestroyed) {
					throw new TypeError("Cannot read properties of null (reading 'x')");
				}
				return {
					screen: { width: 800, height: 600 },
					view: { center: { x: 200, y: 100 }, scale: 1 },
				};
			},
		},
	} as unknown as MapSession;

	view.rerender(
		<MapSessionProvider value={freshSession}>
			<TokenHudHost />
		</MapSessionProvider>,
	);
	expect(view.getByLabelText("棋子操作")).toBeTruthy();
	expect(freshViewInfoCalls).toBeGreaterThan(0);

	// 模拟 HMR 期间新 engine 突然销毁后再次渲染与派发 viewport：不得抛错也不再读 viewInfo
	const callsBeforeDestroy = freshViewInfoCalls;
	freshDestroyed = true;
	act(() =>
		freshEvents.emit("viewport", {
			screen: { width: 800, height: 600 },
			view: { center: { x: 220, y: 100 }, scale: 1 },
		} as never),
	);
	view.rerender(
		<MapSessionProvider value={freshSession}>
			<TokenHudHost />
		</MapSessionProvider>,
	);
	expect(view.queryByLabelText("棋子操作")).toBeNull();
	expect(freshViewInfoCalls).toBe(callsBeforeDestroy);
	expect(freshEvents.listenerCount()).toBe(0);
});
