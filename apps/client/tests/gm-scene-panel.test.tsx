import { afterEach, describe, expect, test } from "bun:test";
import { SceneDto } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { sceneOptions } from "../src/features/gm-console/scene-options";
import { ScenePanel } from "../src/features/gm-console/scene-panel";
import { usePlayStore } from "../src/stores/play-store";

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
};
const local = { id: "local", moduleSceneId: null, name: "码头仓库" };
const copy = { id: "copy", moduleSceneId: template.id, name: "灯塔一层（夜）" };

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
	test("等待开始时提示先进入准备，不能切换场景或建图", () => {
		usePlayStore.setState({
			status: "waiting",
			connected: true,
			catalogScenes: [stage],
		});
		const view = render(<ScenePanel onClose={() => {}} />);
		expect(view.getByText(/准备中/)).toBeTruthy();
		expect(
			view.getByRole("button", { name: "新建地图" }).hasAttribute("disabled"),
		).toBe(true);
		expect(
			view.getByRole("button", { name: /灯塔外景/ }).hasAttribute("disabled"),
		).toBe(true);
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
		expect(view.getByText("舞台")).toBeTruthy();
		expect(view.getByText("地图")).toBeTruthy();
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
