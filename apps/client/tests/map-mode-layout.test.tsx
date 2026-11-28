import { afterEach, describe, expect, test } from "bun:test";
import type { PlayViewport } from "@cogm/theme-sdk";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { GmConsoleLayout } from "../src/themes/default/slots/gm-console-layout";
import { PlayLayout } from "../src/themes/default/slots/play-layout";

afterEach(cleanup);

function renderPlay(viewport: PlayViewport, mapMode: boolean | undefined, chatOpen = true) {
	return render(
		<PlayLayout
			viewport={viewport}
			nodes={{
				stage: <div data-testid="stage" />,
				chat: <div data-testid="chat" />,
				dock: <div data-testid="dock" />,
				composer: <div data-testid="composer" />,
				overlays: null,
				connection: null,
			}}
			view={{
				sessionId: "s1",
				status: "active",
				phase: "free_discussion",
				landscapeChatOpen: chatOpen,
				chatOpen,
				...(mapMode === undefined ? {} : { mapMode }),
			}}
			actions={{ setLandscapeChatOpen: () => undefined }}
		/>,
	);
}

function insetOf(layout: ReturnType<typeof render>): string {
	const root = layout.container.firstElementChild as HTMLElement | null;
	return root?.style.getPropertyValue("--map-stage-inset") ?? "";
}

describe("玩家布局：地图模式", () => {
	test("舞台场景（缺省 / false）保持原布局：没有地图留白变量，桌面 dock 仍在顶部", () => {
		for (const mapMode of [undefined, false]) {
			const layout = renderPlay("desktop", mapMode);
			expect(insetOf(layout)).toBe("");
			// dock 在顶部居中的覆盖层里，而不是侧栏卡片内
			expect(layout.getByTestId("dock").closest('[class*="w-[clamp(344px"]')).toBeNull();
			layout.unmount();
		}
	});

	test("桌面地图模式：地图避开右侧聊天栏，dock 收进侧栏卡片", () => {
		const layout = renderPlay("desktop", true);
		expect(insetOf(layout)).toContain("clamp(344px, 26vw, 400px)");
		const card = layout.getByTestId("dock").closest('[class*="w-[clamp(344px"]');
		expect(card).not.toBeNull();
		expect(card?.contains(layout.getByTestId("chat"))).toBe(true);
	});

	test("桌面地图模式收起聊天栏后，地图四周只留边距，dock 与展开按钮并排", () => {
		const layout = renderPlay("desktop", true, false);
		expect(insetOf(layout)).toBe("1rem 1rem 1rem 1rem");
		expect(layout.queryByTestId("chat")).toBeNull();
		expect(layout.getByRole("button", { name: "展开桌边对话" })).toBeTruthy();
		expect(layout.getByTestId("dock")).toBeTruthy();
	});

	test("手机横屏地图模式：地图避开聊天栏卡片", () => {
		const layout = renderPlay("landscape", true);
		expect(insetOf(layout)).toContain("clamp(256px, 38vw, 320px)");
		expect(layout.getByTestId("dock").closest('[class*="w-[clamp(256px"]')).not.toBeNull();
	});

	test("手机竖屏地图模式：地图铺满，聊天记录默认收进底部面板，可展开", () => {
		const layout = renderPlay("portrait", true);
		// 地图不再是 40dvh 的小卡片
		const stageBox = layout.getByTestId("stage").parentElement;
		expect(stageBox?.className).not.toContain("h-[clamp(160px,40dvh,410px)]");
		expect(stageBox?.className).toContain("flex-1");
		// 聊天记录默认收起，骰子 / 追踪 dock 与输入框始终可见
		const chatBox = layout.getByTestId("chat").parentElement;
		expect(chatBox?.className).toContain("hidden");
		expect(layout.getByTestId("dock")).toBeTruthy();
		expect(layout.getByTestId("composer")).toBeTruthy();

		const toggle = layout.getByRole("button", { name: "展开聊天记录" });
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(toggle);
		expect(chatBox?.className).not.toContain("hidden");
		expect(
			layout.getByRole("button", { name: "收起聊天记录" }).getAttribute("aria-expanded"),
		).toBe("true");
	});

	test("手机竖屏舞台场景保持原布局", () => {
		const layout = renderPlay("portrait", false);
		const stageBox = layout.getByTestId("stage").parentElement;
		expect(stageBox?.className).toContain("h-[clamp(160px,40dvh,410px)]");
		expect(layout.queryByRole("button", { name: "展开聊天记录" })).toBeNull();
	});
});

function renderGm(mapMode: boolean | undefined) {
	return render(
		<GmConsoleLayout
			nodes={{
				topbar: <div data-testid="topbar" />,
				controls: <div data-testid="controls" />,
				stage: <div data-testid="stage" />,
				chat: <div data-testid="chat" />,
				dock: <div data-testid="dock" />,
				overlays: null,
				connection: null,
				endedBanner: null,
			}}
			view={{ sessionId: "s1", status: "active", ...(mapMode === undefined ? {} : { mapMode }) }}
		/>,
	);
}

describe("GM 控制台布局：地图模式", () => {
	test("舞台场景没有地图留白变量，保留顶部渐变遮罩", () => {
		const layout = renderGm(undefined);
		const stageBox = layout.getByTestId("stage").parentElement as HTMLElement;
		expect(stageBox.style.getPropertyValue("--map-stage-inset")).toBe("");
		expect(layout.container.querySelector(".bg-linear-to-b")).not.toBeNull();
	});

	test("地图模式声明地图四周要避开的区域（两侧面板、顶栏与 dock），并去掉顶部渐变", () => {
		const layout = renderGm(true);
		const stageBox = layout.getByTestId("stage").parentElement as HTMLElement;
		const inset = stageBox.style.getPropertyValue("--map-stage-inset");
		// 上、左右、下：顶部让出顶栏与 dock，左右让出 clamp(248px, 20vw, 292px) 宽的侧面板
		expect(inset).toMatch(/^\d+(\.\d+)?rem calc\(clamp\(248px, 20vw, 292px\) \+ 2\.25rem\) 1\.5rem$/);
		expect(layout.container.querySelector(".bg-linear-to-b")).toBeNull();
	});

	test("地图模式下手机单列版面默认显示地图页签", () => {
		const layout = renderGm(true);
		const stageBox = layout.getByTestId("stage").parentElement as HTMLElement;
		expect(stageBox.className).not.toContain("max-lg:hidden");
		layout.unmount();
		const stage = renderGm(false);
		const stageBox2 = stage.getByTestId("stage").parentElement as HTMLElement;
		expect(stageBox2.className).toContain("max-lg:hidden");
	});
});
