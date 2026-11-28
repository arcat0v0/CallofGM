import { beforeEach, describe, expect, test } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { ChatEmptyState } from "../src/features/chat/chat-empty-state";
import { SceneAudioControl } from "../src/features/session-stage/scene-audio-control";
import { SceneBackdrop } from "../src/features/session-stage/scene-backdrop";
import { usePlayStore } from "../src/stores/play-store";
import { GmConsoleLayout } from "../src/themes/default/slots/gm-console-layout";
import { GmConsoleStage } from "../src/themes/default/slots/gm-console-stage";
import { PlayLayout } from "../src/themes/default/slots/play-layout";
import { PlayStage } from "../src/themes/default/slots/play-stage";

beforeEach(() => {
	usePlayStore.getState().reset();
});

describe("mobile layout adaptations", () => {
	test("player landscape chat bounds empty-state overflow and uses responsive width", () => {
		const empty = render(
			<ChatEmptyState
				title="还没有人开口"
				description="主持人的场景描述与同伴的回应会出现在这里。"
			/>,
		);
		const emptyContainer = empty.getByText("还没有人开口").parentElement;
		expect(emptyContainer?.className).toContain("min-h-0");
		expect(emptyContainer?.className).toContain("overflow-y-auto");
		empty.unmount();

		const layout = render(
			<PlayLayout
				viewport="landscape"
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
					landscapeChatOpen: true,
					chatOpen: true,
				}}
				actions={{ setLandscapeChatOpen: () => undefined }}
			/>,
		);
		const chatPanel = layout.getByTestId("chat").parentElement;
		expect(chatPanel?.className).toContain("w-[clamp(256px,38vw,320px)]");
		const root = layout.container.firstElementChild as HTMLElement | null;
		expect(root?.style.getPropertyValue("--play-chat-inset")).toContain(
			"clamp(256px, 38vw, 320px)",
		);
	});

	test("player portrait stage locks 16:9 canvas safely and places dialogue below it", () => {
		const stage = render(
			<PlayStage
				viewport="portrait"
				view={{
					sceneName: "密室",
					sceneBgUrl: null,
					status: "active",
					phase: "free_discussion",
					hasDialogue: true,
				}}
				nodes={{
					sceneInfo: <div data-testid="scene-info">密室</div>,
					portrait: <div data-testid="portrait" />,
					dialogue: <div data-testid="dialogue">台词</div>,
					audio: <div data-testid="audio" />,
				}}
			/>,
		);
		const canonical = stage.container.querySelector<HTMLElement>(
			'[data-canonical-stage][data-canonical-mode="aspect"]',
		);
		expect(canonical).not.toBeNull();
		const stageBox = canonical?.parentElement?.closest(".aspect-video");
		expect(stageBox?.className).toContain("max-h-[34dvh]");
		// Dialogue sits outside the 16:9 portrait frame so it never occludes portraits
		expect(canonical?.contains(stage.getByTestId("dialogue"))).toBe(false);
		stage.unmount();

		const layout = render(
			<PlayLayout
				viewport="portrait"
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
					landscapeChatOpen: true,
					chatOpen: true,
				}}
				actions={{ setLandscapeChatOpen: () => undefined }}
			/>,
		);
		const stageWrapper = layout.getByTestId("stage").parentElement;
		expect(stageWrapper?.className).toContain("shrink-0");
	});

	test("player desktop layout reserves dock clearance both with and without chat", () => {
		const baseProps = {
			viewport: "desktop" as const,
			nodes: {
				stage: <div data-testid="stage" />,
				chat: <div data-testid="chat" />,
				dock: <div data-testid="dock" />,
				composer: null,
				overlays: null,
				connection: null,
			},
			actions: { setLandscapeChatOpen: () => undefined },
		};
		const withChat = render(
			<PlayLayout
				{...baseProps}
				view={{
					sessionId: "s1",
					status: "active",
					phase: "free_discussion",
					landscapeChatOpen: true,
					chatOpen: true,
				}}
			/>,
		);
		const rootWithChat = withChat.container
			.firstElementChild as HTMLElement | null;
		expect(rootWithChat?.style.getPropertyValue("--stage-inset-top")).toBe(
			"3.75rem",
		);
		expect(rootWithChat?.style.getPropertyValue("--play-chat-inset")).toContain(
			"clamp(344px, 26vw, 400px)",
		);
		withChat.unmount();

		const full = render(
			<PlayLayout
				{...baseProps}
				view={{
					sessionId: "s1",
					status: "active",
					phase: "free_discussion",
					landscapeChatOpen: false,
					chatOpen: false,
				}}
			/>,
		);
		const rootFull = full.container.firstElementChild as HTMLElement | null;
		expect(rootFull?.style.getPropertyValue("--stage-inset-top")).toBe(
			"3.75rem",
		);
		expect(rootFull?.style.getPropertyValue("--play-chat-inset")).toBe("0px");
	});

	test("scene backdrop empty state centers cleanly inside the canonical stage without chat inset shift", () => {
		const backdrop = render(<SceneBackdrop src={undefined} alt="" />);
		const surface = backdrop
			.getByText("暂无场景画面")
			.closest(".pointer-events-none.bg-transparent");
		expect(surface?.className).toContain("rounded-none");
		expect(surface?.className).not.toContain("--play-chat-inset");
		backdrop.unmount();

		const audio = render(<SceneAudioControl variant="landscape" />);
		expect(audio.queryByText("未播放")).toBeNull();
		expect(audio.getByRole("button", { name: "本地静音" })).toBeTruthy();
	});

	test("gm console mounts panes once and switches mobile views cleanly", () => {
		const layout = render(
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
				view={{ sessionId: "s1", status: "active" }}
			/>,
		);

		expect(layout.getAllByTestId("controls")).toHaveLength(1);
		expect(layout.getAllByTestId("chat")).toHaveLength(1);
		expect(layout.getAllByTestId("stage")).toHaveLength(1);
		expect(layout.getAllByTestId("dock")).toHaveLength(1);

		const chatRadio = layout.getByRole("radio", { name: "对话" });
		const controlsRadio = layout.getByRole("radio", { name: "控场" });
		const stageRadio = layout.getByRole("radio", { name: "舞台" });

		expect(chatRadio.getAttribute("aria-checked")).toBe("true");
		expect(layout.getByTestId("controls").parentElement?.className).toContain(
			"max-lg:hidden",
		);
		expect(layout.getByTestId("chat").parentElement?.className).not.toContain(
			"max-lg:hidden",
		);

		fireEvent.click(controlsRadio);
		expect(controlsRadio.getAttribute("aria-checked")).toBe("true");
		expect(
			layout.getByTestId("controls").parentElement?.className,
		).not.toContain("max-lg:hidden");
		expect(layout.getByTestId("chat").parentElement?.className).toContain(
			"max-lg:hidden",
		);

		fireEvent.click(stageRadio);
		expect(stageRadio.getAttribute("aria-checked")).toBe("true");
		expect(layout.getByTestId("stage").parentElement?.className).not.toContain(
			"max-lg:hidden",
		);
	});

	test("gm console layout applies desktop side and top insets while GmConsoleStage stays reusable", () => {
		const layout = render(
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
				view={{ sessionId: "s1", status: "active" }}
			/>,
		);
		const stageSlot = layout.container.querySelector("[data-gm-stage-slot]");
		expect(stageSlot?.className).toContain("[--play-chat-inset:0px]");
		expect(stageSlot?.className).toContain("lg:[--play-chat-inset:");
		expect(stageSlot?.className).toContain("lg:[--play-stage-left-inset:");
		expect(stageSlot?.className).toContain("lg:[--stage-inset-top:");
		layout.unmount();

		const stage = render(
			<GmConsoleStage
				view={{
					sceneName: "密室",
					sceneBgUrl: null,
					status: "active",
					phase: "free_discussion",
					hasDialogue: false,
				}}
				nodes={{
					sceneInfo: null,
					portrait: null,
					dialogue: null,
					audio: null,
				}}
			/>,
		);
		expect(
			stage.container.querySelector(
				'[data-canonical-stage][data-canonical-mode="scaled"]',
			),
		).not.toBeNull();
	});
});
