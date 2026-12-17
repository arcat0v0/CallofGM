import { afterEach, describe, expect, test } from "bun:test";
import { defaultMapConfig } from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapLayerId } from "../src/features/map/engine/layers";
import type { MapToolMode } from "../src/features/map/engine/tools";
import type { MapSession } from "../src/features/map/map-session";
import { emptyTempState, type SceneTempState } from "../src/features/map/store/map-state";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";
import { SelectToolSettings } from "../src/features/map/tokens/select-tool";
import { SharedTargetViewerPill } from "../src/features/map/tokens/shared-target-pill";
import { SharedTargetSettings } from "../src/features/map/tokens/shared-targets";
import { TargetPanel } from "../src/features/map/tokens/target-panel";

afterEach(cleanup);

function makeSession(
	role: "gm" | "pc" | "ob",
	initialTemp: SceneTempState = emptyTempState(),
	screen = { width: 1024, height: 768 },
) {
	const events = new TypedEmitter<MapEngineEvents>();
	const tempListeners = new Set<() => void>();
	let tempState = initialTemp;
	let targets: readonly string[] = ["e1"];
	let tokenDocReads = 0;
	const selectSettings = new SelectToolSettings();
	const sharedTargets = new SharedTargetSettings(() =>
		role === "gm" ? "gm:me" : "user:me",
	);
	const permissions = createScenePermissions(
		{
			isGm: role === "gm",
			userId: "me",
			seatRole: role === "gm" ? null : role,
			characterId: role === "pc" ? "c-me" : null,
		},
		{ allowPlayerDrawings: true },
	);
	const session = {
		selectSettings,
		sharedTargets,
		store: {
			kind: "session" as const,
			permissions,
			getLevelId: () => null,
			getDocs: (collection: string) =>
				collection === "tokens"
					? (() => {
							tokenDocReads += 1;
							return [
								{
									id: "e1",
									x: 100,
									y: 100,
									width: 1,
									height: 1,
									hidden: false,
									levelId: null,
									name: "敌人",
								},
							];
						})()
					: [],
			subscribe: () => () => {},
			temp: {
				getState: () => tempState,
				subscribe: (listener: () => void) => {
					tempListeners.add(listener);
					return () => tempListeners.delete(listener);
				},
				sendCursor: () => {},
				sendPing: () => {},
				sendRuler: () => {},
				sendDragPreview: () => {},
				sendTargets: () => {},
			},
		},
		engine: {
			events,
			config: defaultMapConfig(),
			getHiddenLayers: () => [] as readonly MapLayerId[],
			getVisibleVision: () => null,
			isTokenConcealed: () => false,
			canSeeWorld: () => true,
			toolMode: "target" as MapToolMode,
			setToolMode: () => {},
			getTargets: () => targets,
			setTargets: (ids: readonly string[]) => {
				targets = ids;
				events.emit("targets", { ids });
			},
			getSelection: () => ["own"],
			viewInfo: () => ({ screen }),
		},
	} as unknown as MapSession;

	return {
		session,
		sharedTargets,
		targets: () => targets,
		tokenDocReads: () => tokenDocReads,
		resetTokenDocReads: () => {
			tokenDocReads = 0;
		},
		setTemp(next: SceneTempState) {
			tempState = next;
			act(() => {
				for (const listener of tempListeners) {
					listener();
				}
			});
		},
	};
}

describe("TargetPanel 与 OB 队友目标共享交互", () => {
	test("PC/GM 默认关闭共享；开启后展示状态并可随时关闭；接收方展示队友名牌并可关闭显示，不改本机目标", () => {
		const allyTemp: SceneTempState = {
			...emptyTempState(),
			sharedTargets: {
				"user:ally": {
					holderKey: "user:ally",
					name: "调查员乙",
					color: "hsl(160 75% 62%)",
					isGm: false,
					tokenIds: ["e1"],
					updatedAt: Date.now(),
				},
			},
		};
		const h = makeSession("pc", allyTemp);
		const view = render(<TargetPanel session={h.session} hint="提示" />);

		const shareBtn = view.getByRole("button", { name: "共享我的目标" });
		const showBtn = view.getByRole("button", { name: "显示队友目标" });
		expect(shareBtn.getAttribute("aria-pressed")).toBe("false");
		expect(showBtn.getAttribute("aria-pressed")).toBe("true");
		expect(view.getByText("调查员乙")).toBeTruthy();

		// 开启共享
		fireEvent.click(shareBtn);
		expect(h.sharedTargets.shareOwn).toBe(true);
		expect(shareBtn.getAttribute("aria-pressed")).toBe("true");
		expect(view.getByText("正在向队友共享当前目标")).toBeTruthy();

		// 关闭共享
		fireEvent.click(shareBtn);
		expect(h.sharedTargets.shareOwn).toBe(false);
		expect(view.queryByText("正在向队友共享当前目标")).toBeNull();

		// 接收方关闭显示队友目标
		fireEvent.click(showBtn);
		expect(h.sharedTargets.showRemote).toBe(false);
		expect(view.getByText("已隐藏队友目标")).toBeTruthy();
		expect(view.queryByText("调查员乙")).toBeNull();

		// 本机目标集合完全不受影响
		expect(h.targets()).toEqual(["e1"]);
	});

	test("GM 开启共享时明确提示隐藏棋子仅自己可见", () => {
		const h = makeSession("gm", emptyTempState(), { width: 360, height: 420 });
		const view = render(<TargetPanel session={h.session} hint="窄屏隐藏说明" />);
		fireEvent.click(view.getByRole("button", { name: "共享我的目标" }));
		expect(view.getByText("正在共享（隐藏棋子仅自己可见）")).toBeTruthy();
	});

	test("OB 无发送入口，但在队友共享目标时可通过独立胶囊关闭与恢复显示", () => {
		const h = makeSession("ob");
		const view = render(
			<SharedTargetViewerPill
				session={h.session}
				ownHolderKey={() => "player:ob1"}
			/>,
		);
		// 无队友共享时不占位
		expect(view.container.textContent).toBe("");

		// 队友共享可见目标后出现切换胶囊
		h.setTemp({
			...emptyTempState(),
			sharedTargets: {
				"user:ally": {
					holderKey: "user:ally",
					name: "调查员甲",
					color: "#ff8844",
					isGm: false,
					tokenIds: ["e1"],
					updatedAt: Date.now(),
				},
			},
		});
		const toggle = view.getByRole("button", { name: "队友目标（1）" });
		expect(toggle.getAttribute("aria-pressed")).toBe("true");

		fireEvent.click(toggle);
		expect(h.sharedTargets.showRemote).toBe(false);
		expect(view.getByRole("button", { name: "已隐藏队友目标" })).toBeTruthy();

		// 关闭显示期间即使收到光标或目标变动也不遍历棋子
		h.resetTokenDocReads();
		h.setTemp({
			...h.session.store.temp!.getState(),
			cursors: {
				"user:other": {
					holderKey: "user:other",
					name: "甲",
					color: "#ff8844",
					isGm: false,
					position: { x: 10, y: 20 },
					updatedAt: Date.now(),
				},
			},
		});
		expect(h.tokenDocReads()).toBe(0);

		// 恢复显示后移除最后一个目标：OB 胶囊立刻消失
		fireEvent.click(view.getByRole("button", { name: "已隐藏队友目标" }));
		expect(view.getByRole("button", { name: "队友目标（1）" })).toBeTruthy();
		h.setTemp({
			...h.session.store.temp!.getState(),
			sharedTargets: {},
		});
		expect(view.container.textContent).toBe("");
	});

	test("他人光标移动不触发 TargetPanel / OB 胶囊重渲染或棋子遍历，无人共享时跳过遍历", () => {
		const h = makeSession("pc", emptyTempState());
		const view = render(<TargetPanel session={h.session} hint="提示" />);
		// 无人共享：首屏即跳过 visibleTokens 遍历
		expect(h.tokenDocReads()).toBe(0);

		// 连续收到光标更新：不触发重渲染或棋子遍历
		const sharedRef = h.session.store.temp!.getState().sharedTargets;
		h.setTemp({
			...h.session.store.temp!.getState(),
			sharedTargets: sharedRef,
			cursors: {
				"user:other": {
					holderKey: "user:other",
					name: "路人",
					color: "#44ddaa",
					isGm: false,
					position: { x: 50, y: 60 },
					updatedAt: Date.now(),
				},
			},
		});
		expect(h.tokenDocReads()).toBe(0);

		// 收到共享目标 -> 显示队友 -> 再移除最后目标 -> 队友名牌消失
		h.setTemp({
			...h.session.store.temp!.getState(),
			sharedTargets: {
				"user:ally": {
					holderKey: "user:ally",
					name: "队友丙",
					color: "#ff8844",
					isGm: false,
					tokenIds: ["e1"],
					updatedAt: Date.now(),
				},
			},
		});
		expect(view.getByText("队友丙")).toBeTruthy();
		const readsAfterShare = h.tokenDocReads();
		expect(readsAfterShare).toBeGreaterThan(0);

		// 有共享目标时，他人光标移动仍然不触发 TargetPanel 重渲染与棋子遍历
		h.setTemp({
			...h.session.store.temp!.getState(),
			cursors: {
				"user:other": {
					holderKey: "user:other",
					name: "路人",
					color: "#44ddaa",
					isGm: false,
					position: { x: 80, y: 90 },
					updatedAt: Date.now(),
				},
			},
		});
		expect(h.tokenDocReads()).toBe(readsAfterShare);

		// 移除最后一个共享目标：名牌立即清空且跳过遍历
		h.resetTokenDocReads();
		h.setTemp({
			...h.session.store.temp!.getState(),
			sharedTargets: {},
		});
		expect(view.queryByText("队友丙")).toBeNull();
		expect(h.tokenDocReads()).toBe(0);
	});
});
