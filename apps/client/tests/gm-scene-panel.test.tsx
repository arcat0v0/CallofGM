import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { defaultMapConfig, SceneDto } from "@cogm/shared";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { GmToolProvider } from "../src/features/gm-console/gm-tool-context";
import { GmToolDock } from "../src/features/gm-console/gm-tool-dock";
import { sceneOptions } from "../src/features/gm-console/scene-options";
import { ScenePanel } from "../src/features/gm-console/scene-panel";
import { VoiceController } from "../src/features/voice/voice-controller";
import { usePlayStore } from "../src/stores/play-store";

const sent: Array<{ type: string; payload: unknown }> = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return `scene-${sent.length}`;
	},
}));

const stage = SceneDto.parse({
	id: "stage",
	moduleId: "module",
	name: "灯塔外景",
	bgAssetId: null,
	sortOrder: 0,
	createdAt: 1,
});
const template = {
	...stage,
	id: "map",
	kind: "map" as const,
	name: "灯塔一层",
	map: defaultMapConfig({
		background: { assetId: "tower", kind: "image", width: 800, height: 600 },
	}),
};
const local = { id: "local", moduleSceneId: null, name: "码头仓库" };
const copy = { id: "copy", moduleSceneId: template.id, name: "灯塔一层（夜）" };

beforeEach(() => {
	sent.length = 0;
	usePlayStore.setState({
		status: "active",
		connected: true,
		ruleId: "coc7e",
		viewer: { ...usePlayStore.getState().viewer, isGm: true },
		catalogScenes: [stage, template],
		scene: stage,
	});
});

async function reply(accepted: boolean) {
	await act(async () => {
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			commandId: `scene-${sent.length}`,
			type: accepted ? "command:accepted" : "command:rejected",
			payload: accepted ? {} : { code: "VALIDATION_FAILED" },
		});
	});
}

afterEach(() => {
	cleanup();
	usePlayStore.getState().reset();
});

describe("GM 场景与地图", () => {
	test("舞台和未实例化的模组地图按场景切换，团内地图按实例切换", () => {
		const catalog = [stage, template];
		expect(sceneOptions(catalog, [local]).map((item) => item.command)).toEqual([
			{ sessionSceneId: "local" },
			{ sceneId: "stage" },
			{ sceneId: "map" },
		]);
		const linked = sceneOptions(catalog, [local, copy]);
		expect(linked.map((item) => item.name)).toEqual([
			"码头仓库",
			"灯塔外景",
			"灯塔一层（夜）",
		]);
		expect(linked[2]?.command).toEqual({ sessionSceneId: "copy" });
		expect(sceneOptions([], [local, copy]).map((item) => item.command)).toEqual(
			[{ sessionSceneId: "local" }, { sessionSceneId: "copy" }],
		);
	});
	test("等待开始、断线、非主持人或结团时可看信息，不能切换场景或建图", () => {
		usePlayStore.setState({ status: "waiting" });
		const view = render(<ScenePanel onClose={() => {}} />);
		expect(view.getByText(/准备中/)).toBeTruthy();
		const checkDisabled = () => {
			for (const name of ["新建地图", "切换全团到「灯塔一层」"]) {
				const button = view.getByRole("button", { name });
				expect(button.hasAttribute("disabled")).toBe(true);
				fireEvent.click(button);
			}
		};
		checkDisabled();
		act(() => usePlayStore.setState({ status: "active", connected: false }));
		checkDisabled();
		act(() => usePlayStore.setState({ status: "ended", connected: true }));
		checkDisabled();
		act(() =>
			usePlayStore.setState({
				status: "active",
				viewer: { ...usePlayStore.getState().viewer, isGm: false },
			}),
		);
		checkDisabled();
		expect(sent).toHaveLength(0);
	});
	test("浏览缩略图和本团条目不发命令，当前场景不可重复切换", () => {
		usePlayStore.setState({ sessionMaps: [local] });
		const close = mock(() => {});
		const view = render(<ScenePanel onClose={close} />);
		const current = view.getByRole("button", { name: /灯塔外景/ });
		expect(current.getAttribute("aria-current")).toBe("true");
		fireEvent.click(current);
		const browse = view.getByRole("button", { name: /灯塔一层 模组地图/ });
		fireEvent.click(browse.querySelector("img")!);
		expect(browse.getAttribute("aria-expanded")).toBe("true");
		expect(view.getByText("模组底图缩略图")).toBeTruthy();
		expect(
			view.container.querySelector("figure img")?.getAttribute("src"),
		).toBe("/api/v1/media/tower?variant=thumb");
		fireEvent.error(browse.querySelector("img")!);
		expect(view.getByText("暂无缩略图")).toBeTruthy();
		expect(view.container.querySelector("figure img")).toBeNull();
		fireEvent.click(view.getByText(local.name));
		expect(view.getByText("暂无缩略图")).toBeTruthy();
		expect(view.queryByText("模组底图缩略图")).toBeNull();
		expect(usePlayStore.getState().scene?.id).toBe(stage.id);
		expect(usePlayStore.getState().sessionMaps).toEqual([local]);
		expect(sent).toHaveLength(0);
		expect(close).not.toHaveBeenCalled();
	});
	test("直接切换等待回执，拒绝后可重试，确认后才收起", async () => {
		usePlayStore.setState({ status: "preparing", sessionMaps: [local] });
		const close = mock(() => {});
		const view = render(<ScenePanel onClose={close} />);
		const target = view.getByRole("button", { name: "切换全团到「灯塔一层」" });
		fireEvent.click(target);
		fireEvent.click(target);
		expect(sent).toEqual([
			{ type: "scene:switch", payload: { sceneId: "map" } },
		]);
		expect(
			view
				.getByRole("button", { name: "切换全团到「码头仓库」" })
				.hasAttribute("disabled"),
		).toBe(true);
		expect(usePlayStore.getState().scene?.id).toBe(stage.id);
		expect(close).not.toHaveBeenCalled();
		await reply(false);
		expect(close).not.toHaveBeenCalled();
		expect(target.hasAttribute("disabled")).toBe(false);
		fireEvent.click(target);
		await reply(true);
		expect(sent).toHaveLength(2);
		expect(close).toHaveBeenCalledTimes(1);
		expect(usePlayStore.getState().scene?.id).toBe(stage.id);
	});
	test("工具坞跟随广播与团内改名，地图切回舞台后仍用原实例", async () => {
		const view = render(
			<GmToolProvider>
				<GmToolDock voice={new VoiceController()} />
			</GmToolProvider>,
		);
		const dock = view.getByRole("button", { name: "场景与地图" });
		expect(dock.textContent).toContain("舞台 · 灯塔外景");
		const broadcast = (type: string, payload: Record<string, unknown>) => {
			act(() =>
				usePlayStore.getState().applyMessage({
					protocolVersion: 1,
					eventId: usePlayStore.getState().lastEventId + 1,
					type,
					payload,
				}),
			);
		};
		broadcast("scene:changed", {
			sceneId: template.id,
			name: template.name,
			bgAssetId: null,
			kind: "map",
			sessionSceneId: copy.id,
			map: template.map,
		});
		broadcast("scene:map-updated", {
			sceneId: copy.id,
			name: copy.name,
			map: template.map,
		});
		expect(dock.textContent).toContain("全团 · 地图 · 灯塔一层（夜）");
		fireEvent.click(dock);
		expect(view.getByText("全团展示中")).toBeTruthy();
		expect(view.getByText("模组地图 · 本团副本")).toBeTruthy();
		fireEvent.click(
			view.getByRole("button", { name: "切换全团到「灯塔外景」" }),
		);
		expect(sent[0]).toEqual({
			type: "scene:switch",
			payload: { sceneId: stage.id },
		});
		broadcast("scene:changed", {
			sceneId: stage.id,
			name: stage.name,
			bgAssetId: null,
			kind: "stage",
		});
		await reply(true);
		expect(dock.textContent).toContain("舞台 · 灯塔外景");
		expect(dock.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(dock);
		fireEvent.click(
			view.getByRole("button", { name: "切换全团到「灯塔一层（夜）」" }),
		);
		expect(sent[1]).toEqual({
			type: "scene:switch",
			payload: { sessionSceneId: copy.id },
		});
		await reply(true);
	});
	test("CoC 团在准备阶段能搜索本团地图并打开空白网格入口", () => {
		usePlayStore.setState({
			status: "preparing",
			connected: true,
			ruleId: "coc7e",
			catalogScenes: [stage, template],
			sessionMaps: [local, copy],
		});
		const view = render(<ScenePanel onClose={() => {}} />);
		expect(view.getByText("模组舞台")).toBeTruthy();
		expect(view.getByText("模组地图 · 本团副本")).toBeTruthy();
		fireEvent.input(view.getByRole("searchbox", { name: "搜索场景或地图" }), {
			target: { value: "仓库" },
		});
		expect(view.queryAllByText("灯塔外景")).toHaveLength(0);
		expect(view.getByText("本团地图")).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "新建地图" }));
		expect(view.getByRole("button", { name: "使用空白网格" })).toBeTruthy();
		expect(view.getByRole("button", { name: "选择图片或视频" })).toBeTruthy();
	});
});
