import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapToolMode } from "../src/features/map/engine/tools";
import type { MapSession } from "../src/features/map/map-session";
import { SelectToolSettings } from "../src/features/map/tokens/select-tool";
import { TargetPanel } from "../src/features/map/tokens/target-panel";

afterEach(cleanup);

function panelSession(screen = { width: 1024, height: 768 }) {
	const events = new TypedEmitter<MapEngineEvents>();
	let targets: readonly string[] = ["e1", "e2"];
	let currentScreen = screen;
	const modeCalls: MapToolMode[] = [];
	const setSelectionCalls: Array<readonly string[]> = [];
	const selectSettings = new SelectToolSettings();
	const session = {
		selectSettings,
		engine: {
			events,
			toolMode: "target" as MapToolMode,
			setToolMode: (mode: MapToolMode) => modeCalls.push(mode),
			getTargets: () => targets,
			setTargets: (ids: readonly string[]) => {
				targets = ids;
				events.emit("targets", { ids });
			},
			getSelection: () => ["own"],
			setSelection: (ids: readonly string[]) => setSelectionCalls.push(ids),
			viewInfo: () => ({ screen: currentScreen }),
		},
	} as unknown as MapSession;
	return {
		session,
		events,
		selectSettings,
		modeCalls,
		setSelectionCalls,
		targets: () => targets,
		resize: (next: { width: number; height: number }) => {
			currentScreen = next;
			act(() => {
				events.emit("viewport", { screen: next } as never);
			});
		},
	};
}

describe("TargetPanel", () => {
	test("toggles additive multi-target with pressed state, clears targets without touching selection, and resets additive on close", () => {
		const h = panelSession();
		const view = render(
			<TargetPanel session={h.session} hint="桌面提示文案" />,
		);

		const panel = view.getByRole("group", { name: "指定目标" });
		expect(panel.textContent).toContain("已指定 2 个目标");
		expect(panel.textContent).toContain("桌面提示文案");

		const additive = view.getByRole("button", { name: "多选追加" });
		expect(additive.getAttribute("aria-pressed")).toBe("false");
		fireEvent.click(additive);
		expect(additive.getAttribute("aria-pressed")).toBe("true");
		expect(h.selectSettings.targetAdditive).toBe(true);
		expect(panel.textContent).toContain("退出目标模式自动关闭");

		// 外部设置重置时按钮选中态同步更新
		act(() => {
			h.selectSettings.setTargetAdditive(false);
		});
		expect(additive.getAttribute("aria-pressed")).toBe("false");

		// 再次开启并测试清空目标（不影响移动选择）
		fireEvent.click(additive);
		expect(h.selectSettings.targetAdditive).toBe(true);
		fireEvent.click(view.getByRole("button", { name: "清空目标" }));
		expect(h.targets()).toEqual([]);
		expect(h.setSelectionCalls).toEqual([]);
		expect(panel.textContent).toContain("未指定目标");
		expect((view.getByRole("button", { name: "清空目标" }) as HTMLButtonElement).disabled).toBe(true);

		// 关闭面板退出目标模式并重置追加开关
		fireEvent.click(view.getByRole("button", { name: "关闭面板" }));
		expect(h.selectSettings.targetAdditive).toBe(false);
		expect(h.modeCalls).toEqual(["select"]);
	});

	test("collapses verbose hint on compact/narrow canvas while keeping count, additive toggle and clear accessible", () => {
		const h = panelSession({ width: 360, height: 420 });
		const view = render(
			<TargetPanel session={h.session} hint="触屏长提示文案" />,
		);
		const panel = view.getByRole("group", { name: "指定目标" });
		expect(panel.textContent).toContain("已指定 2 个目标");
		expect(panel.textContent).not.toContain("触屏长提示文案");
		expect(view.getByRole("button", { name: "多选追加" })).toBeTruthy();
		expect(view.getByRole("button", { name: "清空目标" })).toBeTruthy();

		// 画布变宽后恢复说明文案
		h.resize({ width: 1024, height: 768 });
		expect(panel.textContent).toContain("触屏长提示文案");
	});
});
