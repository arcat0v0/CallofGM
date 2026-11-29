import {
	afterEach,
	beforeEach,
	describe,
	expect,
	mock,
	spyOn,
	test,
} from "bun:test";
import { toast } from "sonner";
import {
	type SnapshotCharacter,
	THEME_API_VERSION,
	ThemeManifest,
} from "@cogm/shared";
import {
	act,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";
import { ChatMessageCard } from "../src/features/chat/chat-message-card";
import type { ChatMessage } from "../src/features/chat/types";
import { GmChatPanel } from "../src/features/gm-console/gm-chat-panel";
import { GmToolProvider } from "../src/features/gm-console/gm-tool-context";
import { GmStageProvider } from "../src/features/gm-console/gm-stage-context";
import {
	GmPlayerPreviewTrigger,
	GmStagePreviewBar,
} from "../src/features/gm-console/gm-stage-preview-bar";
import { GmStageComposerWindow } from "../src/features/gm-console/gm-stage-window";
import { GmWorkbenchStage } from "../src/features/gm-console/gm-workbench-stage";
import {
	CANONICAL_PORTRAIT_BOTTOM_PCT,
	CANONICAL_STAGE_HEIGHT,
	CANONICAL_STAGE_WIDTH,
	fitCanonicalStage,
} from "../src/features/session-stage/canonical-stage";
import { DialogueBox } from "../src/features/session-stage/dialogue-box";
import { PortraitLayer } from "../src/features/session-stage/portrait-layer";
import { latestStageDialogue } from "../src/features/session-stage/stage-dialogue";
import { usePlayStore } from "../src/stores/play-store";
import { defaultTheme } from "../src/themes/default";
import { GmConsoleStage } from "../src/themes/default/slots/gm-console-stage";
import * as themeLoader from "../src/themes/runtime/loader";
import { registerDefaultTheme } from "../src/themes/runtime/registry";
import { ThemeContext, useTheme } from "../src/themes/runtime/theme-context";

function sampleCharacter(
	characterId: string,
	name: string,
	kind: "pc" | "npc",
): SnapshotCharacter {
	return {
		characterId,
		name,
		kind,
		ruleId: "coc7e",
		currentExpressionKey: null,
		state: null,
		portraits: [
			{
				expressionKey: "default",
				portraitAssetId: `asset-${characterId}`,
				isDefault: true,
				label: "默认",
				sortOrder: 0,
			},
		],
		claim: null,
		sheet: null,
	};
}

const originalMatchMedia = window.matchMedia;
const commands: Array<{ type: string; payload: Record<string, unknown> }> = [];
mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: Record<string, unknown>) => {
		commands.push({ type, payload });
		return `stage-${commands.length}`;
	},
}));

beforeEach(() => {
	mockViewport(true);
	registerDefaultTheme(defaultTheme);
	commands.length = 0;
	usePlayStore.getState().reset();
	usePlayStore.setState({
		status: "active",
		phase: "performance_time",
		scene: { id: "s1", name: "弗兰克餐馆 · 街景", bgAssetId: null },
		messages: [],
	});
});

afterEach(() => {
	window.matchMedia = originalMatchMedia;
	mock.restore();
});

function renderDirector({ composer = false }: { composer?: boolean } = {}) {
	const view = render(
		<GmStageProvider>
			<GmPlayerPreviewTrigger />
			<GmStagePreviewBar />
			<GmWorkbenchStage />
			{composer ? <GmStageComposerWindow /> : null}
			<input aria-label="Outside input" />
		</GmStageProvider>,
	);
	return view;
}

function mockViewport(desktop: boolean) {
	window.matchMedia = (query: string) =>
		({
			matches: desktop && query.includes("1024"),
			media: query,
			onchange: null,
			addEventListener() {},
			removeEventListener() {},
			addListener() {},
			removeListener() {},
			dispatchEvent: () => false,
		}) as MediaQueryList;
}

function speakingCharacter() {
	const actor = sampleCharacter("pc-1", "林婉", "pc");
	actor.currentExpressionKey = "default";
	actor.portraits.push({
		expressionKey: "alert",
		portraitAssetId: "asset-alert",
		isDefault: false,
		label: "警觉",
		sortOrder: 1,
	});
	return actor;
}

function receiveLayout(payload: Record<string, unknown>, eventId = 1) {
	act(() =>
		usePlayStore.getState().applyMessage({
			protocolVersion: 1,
			eventId,
			occurredAt: eventId,
			type: "stage:layout-changed",
			payload,
		}),
	);
}

function lastLayout() {
	return commands.at(-1)?.payload ?? {};
}

function selectPortrait(
	image: Element,
	pointerId = 1,
	clientX = 320,
	clientY = 300,
) {
	fireEvent.pointerDown(image, { pointerId, button: 0, clientX, clientY });
}

function mockStageDimensions(container: HTMLElement) {
	const layer = container.querySelector("[data-stage-portrait-layer]")!;
	spyOn(layer, "getBoundingClientRect").mockReturnValue(
		DOMRect.fromRect({ width: 1000, height: 500 }),
	);
}

describe("GM stage and speaker labels", () => {
	test("GM identity is labelled as 主持人 rather than 旁白", () => {
		const view = render(
			<GmToolProvider>
				<GmChatPanel />
			</GmToolProvider>,
		);
		expect(view.getByText("主持人")).toBeTruthy();
		expect(view.queryByText("旁白")).toBeNull();
	});

	test("chat card shows the expression badge next to the speaker", () => {
		const view = render(
			<ChatMessageCard
				message={{
					id: "card-1",
					sortKey: 1,
					speakerName: "礼帽男子",
					speakerRoleLabel: "NPC",
					expressionLabel: "tip_hat_smile",
					avatarInitials: "礼",
					avatarBg: "bg-default",
					avatarFg: "text-foreground",
					time: "16:04",
					body: "你好",
					tone: "ic",
				}}
			/>,
		);
		expect(view.getByText("tip_hat_smile")).toBeTruthy();
	});

	test("stage dialogue displays the expression beside the speaker label", () => {
		const view = render(
			<DialogueBox
				speaker="礼帽男子"
				roleLabel="NPC"
				expressionLabel="tip_hat_smile"
				text="你好"
			/>,
		);
		expect(view.getByText("tip_hat_smile")).toBeTruthy();
	});

	test("portraitless characters speak without creating a live stage placeholder", () => {
		usePlayStore.setState({
			characters: [
				{ ...sampleCharacter("yumi", "由美", "pc"), portraits: [] },
				sampleCharacter("mirror", "御剑镜", "pc"),
			],
		});
		const view = render(
			<>
				<PortraitLayer />
				<DialogueBox speaker="由美" text="等一下。" />
			</>,
		);
		expect(
			view.container.querySelector('[data-stage-character="yumi"]'),
		).toBeNull();
		expect(view.getByRole("img", { name: "御剑镜" })).toBeTruthy();
		expect(view.getByText("由美")).toBeTruthy();
		expect(view.getByText("等一下。")).toBeTruthy();
	});

	test("stage editing retains the position of a portraitless character", () => {
		usePlayStore.setState({
			characters: [{ ...sampleCharacter("yumi", "由美", "pc"), portraits: [] }],
		});
		const selected: string[] = [];
		const view = render(
			<PortraitLayer
				interactive={{
					selectedId: null,
					draggingId: null,
					onSelect: (id) => selected.push(id),
					onPointerDownMove: () => undefined,
					onPointerDownScale: () => undefined,
				}}
			/>,
		);
		fireEvent.pointerDown(view.getByText("由美"));
		expect(selected).toEqual(["yumi"]);
		expect(view.queryByRole("img")).toBeNull();
	});

	test("stage dialogue and speaker focus use only presented roleplay messages", () => {
		const presented: ChatMessage = {
			id: "presented",
			sortKey: 1,
			speakerName: "由美",
			speakerRoleLabel: "PC",
			avatarInitials: "由",
			avatarBg: "",
			avatarFg: "",
			time: "20:00",
			body: "等一下。",
			tone: "ic",
		};
		const excluded: ChatMessage[] = [
			{ ...presented, id: "pending", pending: true },
			{ ...presented, id: "rejected", rejected: true },
			{ ...presented, id: "ooc", tone: "ooc" },
		];
		expect(latestStageDialogue(excluded)).toBeUndefined();
		expect(latestStageDialogue([presented, ...excluded])).toBe(presented);
	});

	test("long stage dialogue scrolls in place and resets for a new line", () => {
		const first = "旧日发言\n".repeat(40);
		const view = render(<DialogueBox speaker="主持人" text={first} />);
		const body = view.container.querySelector("p");
		expect(body?.textContent).toBe(first);
		expect(body?.classList.contains("overflow-y-auto")).toBe(true);

		if (body) {
			body.scrollTop = 120;
		}
		view.rerender(<DialogueBox speaker="主持人" text="新发言" />);
		expect(body?.scrollTop).toBe(0);
	});

	test("delegated GM stage shows the empty state for a selected scene with no background", () => {
		const view = render(
			<GmConsoleStage
				view={{
					sceneName: "弗兰克餐馆 · 街景",
					sceneBgUrl: null,
					status: "active",
					phase: "performance_time",
					hasDialogue: false,
				}}
				nodes={{
					sceneInfo: null,
					portrait: <div data-testid="portrait">立绘</div>,
					dialogue: null,
					audio: null,
				}}
			/>,
		);
		const title = view.getByText("暂无场景画面");
		expect(
			view.getByText("选择场景或背景后，画面会显示在这里。"),
		).not.toBeNull();
		const surface = title.closest(".pointer-events-none.bg-transparent");
		expect(surface?.className).toContain("rounded-none");
		expect(
			view.container.querySelector("svg.lucide-clapperboard"),
		).not.toBeNull();
		expect(view.getByTestId("portrait")).not.toBeNull();
		expect(view.container.querySelector("img")).toBeNull();
	});

	test("delegated GM stage crossfades backgrounds and restores empty state on deselection", async () => {
		const nodes = {
			sceneInfo: null,
			portrait: null,
			dialogue: null,
			audio: null,
		};
		const view = render(
			<GmConsoleStage
				view={{
					sceneName: "弗兰克餐馆 · 街景",
					sceneBgUrl: "/media/first.png",
					status: "active",
					phase: "performance_time",
					hasDialogue: false,
				}}
				nodes={nodes}
			/>,
		);
		expect(
			view.container.querySelector('img[src="/media/first.png"]'),
		).not.toBeNull();

		view.rerender(
			<GmConsoleStage
				view={{
					sceneName: "夜色街道",
					sceneBgUrl: "/media/second.png",
					status: "active",
					phase: "performance_time",
					hasDialogue: false,
				}}
				nodes={nodes}
			/>,
		);
		await waitFor(() => {
			expect(
				view.container.querySelector('img[src="/media/first.png"]'),
			).not.toBeNull();
			const front = view.container.querySelector(
				'img[src="/media/second.png"]',
			);
			expect(front?.className).toContain("opacity-100");
		});

		view.rerender(
			<GmConsoleStage
				view={{
					sceneName: "夜色街道",
					sceneBgUrl: null,
					status: "active",
					phase: "performance_time",
					hasDialogue: false,
				}}
				nodes={nodes}
			/>,
		);
		await waitFor(() => {
			expect(view.getByText("暂无场景画面")).not.toBeNull();
			expect(view.container.querySelector("img")).toBeNull();
		});
	});

	test("GM stage reuses the player desktop stage layout", () => {
		const view = render(
			<GmConsoleStage
				view={{
					sceneName: "弗兰克餐馆 · 街景",
					sceneBgUrl: null,
					status: "active",
					phase: "performance_time",
					hasDialogue: false,
				}}
				nodes={{
					sceneInfo: null,
					portrait: <div data-testid="portrait">立绘</div>,
					dialogue: null,
					audio: <div data-testid="audio">音频</div>,
				}}
			/>,
		);
		expect(view.getByTestId("portrait")).toBeTruthy();
		expect(view.queryByTestId("audio")).toBeNull();
	});

	test("direct selection and sub-five-pixel motion leave the draft untouched, then dragging edits locally", () => {
		usePlayStore.setState({ characters: [speakingCharacter()] });
		const view = renderDirector();
		const portrait = view.getByRole("img", { name: "林婉" });
		mockStageDimensions(view.container);
		selectPortrait(portrait);
		expect(
			view.container
				.querySelector('[data-stage-character="pc-1"]')
				?.getAttribute("data-selected"),
		).toBe("true");
		fireEvent.pointerMove(window, { pointerId: 1, clientX: 323, clientY: 304 });
		fireEvent.pointerUp(window, { pointerId: 1 });
		expect(usePlayStore.getState().stageDraft).toBeNull();

		selectPortrait(portrait, 2);
		fireEvent.pointerMove(window, {
			pointerId: 2,
			clientX: 420,
			clientY: 275,
			altKey: true,
		});
		fireEvent.pointerUp(window, { pointerId: 2 });
		expect(usePlayStore.getState().stageDraft?.items[0]).toMatchObject({
			x: 60,
			y: 5,
		});
		expect(usePlayStore.getState().stageComposition).toBeNull();
		expect(commands).toEqual([]);
		expect(view.getByText("草稿 · 仅主持人可见")).toBeTruthy();
		const notice = view.container.querySelector("[data-gm-desktop-stage-notice]");
		expect(notice?.closest("[data-canonical-stage]")).toBeNull();
		fireEvent.pointerDown(
			view.container.querySelector("[data-canonical-stage]")!,
			{ button: 0 },
		);
		expect(view.container.querySelector("[data-gm-context-pill]")).toBeNull();
	});

	test("context pill clamps above the selected portrait between open side windows", () => {
		usePlayStore.setState({
			characters: [speakingCharacter(), sampleCharacter("pc-2", "周礼", "pc")],
		});
		const view = renderDirector();
		const stage = view.container.querySelector<HTMLElement>("[data-canonical-stage]")!;
		const portrait = view.getByRole("img", { name: "林婉" });
		const bounds = portrait.closest<HTMLElement>("[data-stage-selection-bounds]")!;
		const panels = render(
			<div data-gm-floating-layer="">
				<div data-slot="gm-floating-window" />
				<div data-slot="gm-floating-window" />
			</div>,
		).container.querySelectorAll<HTMLElement>('[data-slot="gm-floating-window"]');
		spyOn(stage, "getBoundingClientRect").mockReturnValue(
			DOMRect.fromRect({ width: 1440, height: 810 }),
		);
		spyOn(bounds, "getBoundingClientRect").mockReturnValue(
			DOMRect.fromRect({ x: 284, y: 260, width: 160, height: 360 }),
		);
		spyOn(panels[0]!, "getBoundingClientRect").mockReturnValue(
			DOMRect.fromRect({ x: 20, y: 96, width: 272, height: 488 }),
		);
		spyOn(panels[1]!, "getBoundingClientRect").mockReturnValue(
			DOMRect.fromRect({ x: 1148, y: 96, width: 272, height: 650 }),
		);
		selectPortrait(portrait);
		const anchor = view.container.querySelector<HTMLElement>("[data-gm-context-pill]")!;
		Object.defineProperties(anchor, {
			offsetWidth: { value: 360 },
			offsetHeight: { value: 40 },
		});
		Object.defineProperty(anchor.firstElementChild!, "offsetHeight", { value: 40 });
		fireEvent.resize(window);
		expect(anchor.style.left).toBe("304px");
		expect(anchor.style.top).toBe("210px");
	});

	test("context pill changes expression, flips, reorders and takes a selected actor off stage", async () => {
		usePlayStore.setState({
			characters: [speakingCharacter(), sampleCharacter("pc-2", "周礼", "pc")],
		});
		const view = renderDirector();
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		const pill = within(
			view.container.querySelector<HTMLElement>("[data-gm-context-pill]")!,
		);
		fireEvent.keyDown(pill.getByRole("combobox", { name: "舞台表情" }), {
			key: "Enter",
		});
		fireEvent.click(await view.findByRole("option", { name: "警觉" }));
		expect(usePlayStore.getState().stageExpressionDraft).toEqual({
			"pc-1": "alert",
		});

		fireEvent.click(pill.getByRole("button", { name: "水平翻转" }));
		fireEvent.click(pill.getByRole("button", { name: "上移一层" }));
		const byId = new Map(
			usePlayStore
				.getState()
				.stageDraft?.items.map((item) => [item.characterId, item]),
		);
		expect(byId.get("pc-1")?.flipX).toBe(true);
		expect(byId.get("pc-1")?.zIndex).toBeGreaterThan(byId.get("pc-2")!.zIndex);
		fireEvent.click(pill.getByRole("button", { name: "精调" }));
		expect(
			pill.getByRole("slider", { name: "Y" }).getAttribute("aria-valuemin"),
		).toBe("-30");
		expect(
			pill.getByRole("slider", { name: "Y" }).getAttribute("aria-valuemax"),
		).toBe("50");
		fireEvent.keyDown(window, { key: "Escape" });
		expect(view.container.querySelector("[data-gm-fine-tune]")).toBeNull();
		expect(
			view.container.querySelector("[data-gm-context-pill]"),
		).not.toBeNull();
		fireEvent.click(pill.getByRole("button", { name: "下台" }));
		expect(view.queryByRole("img", { name: "林婉" })).toBeNull();
		expect(usePlayStore.getState().stageExpressionDraft).toEqual({});
	});

	test("peek shows authoritative positions and locks editing until returning or discarding", () => {
		usePlayStore.setState({ characters: [speakingCharacter()] });
		const view = renderDirector();
		const image = view.getByRole("img", { name: "林婉" });
		selectPortrait(image);
		fireEvent.keyDown(view.getByRole("textbox", { name: "Outside input" }), {
			key: "ArrowRight",
			bubbles: false,
		});
		expect(usePlayStore.getState().stageDraft).toBeNull();
		fireEvent.keyDown(window, { key: "ArrowRight", shiftKey: true });
		expect(usePlayStore.getState().stageDraft?.items[0]?.x).toBe(55);
		fireEvent.click(view.getByRole("button", { name: "看线上" }));
		expect(view.getByText("正在查看线上画面（只读）")).toBeTruthy();
		expect(
			image.closest<HTMLElement>("[data-stage-character]")?.style.left,
		).toBe("50%");
		expect(view.container.querySelector("[data-gm-context-pill]")).toBeNull();
		fireEvent.keyDown(window, { key: "Delete" });
		expect(usePlayStore.getState().stageDraft?.items).toHaveLength(1);
		fireEvent.click(view.getByRole("button", { name: "返回草稿" }));
		expect(
			image.closest<HTMLElement>("[data-stage-character]")?.style.left,
		).toBe("55%");
		fireEvent.click(view.getByRole("button", { name: "还原" }));
		expect(usePlayStore.getState().stageDraft).toBeNull();
		expect(view.queryByRole("button", { name: /同步放映/ })).toBeNull();
	});

	test("sync sends composition and staged expressions, waits for the matching broadcast and confirms", () => {
		usePlayStore.setState({ characters: [speakingCharacter()] });
		const view = renderDirector();
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "ArrowLeft" });
		act(() =>
			usePlayStore.getState().setStageExpressionDraft({ "pc-1": "alert" }),
		);
		fireEvent.keyDown(view.getByRole("textbox", { name: "Outside input" }), {
			key: "Enter",
			ctrlKey: true,
			bubbles: false,
		});
		expect(commands).toHaveLength(0);
		const success = spyOn(toast, "success");
		fireEvent.click(view.getByRole("button", { name: /同步放映/ }));
		expect(commands).toHaveLength(1);
		expect(commands[0]?.type).toBe("stage:layout");
		expect(lastLayout()).toMatchObject({
			layout: "auto",
			scale: "md",
			composition: usePlayStore.getState().stageDraft,
			expressions: [{ characterId: "pc-1", expressionKey: "alert" }],
		});
		expect(usePlayStore.getState().stageComposition).toBeNull();
		expect(success).not.toHaveBeenCalled();

		receiveLayout({ layout: "auto", scale: "md" });
		expect(view.getByText(/线上舞台排布刚刚更新/)).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "保留草稿" }));
		expect(view.queryByText(/线上舞台排布刚刚更新/)).toBeNull();
		expect(success).not.toHaveBeenCalled();
		receiveLayout(lastLayout(), 2);
		expect(usePlayStore.getState().characters[0]?.currentExpressionKey).toBe(
			"alert",
		);
		expect(usePlayStore.getState().stageExpressionDraft).toEqual({});
		expect(usePlayStore.getState().stageDraft).toBeNull();
		expect(success).toHaveBeenCalledWith("已同步放映");
	});

	test("live sync asks before publishing or discarding a draft", () => {
		usePlayStore.setState({ characters: [speakingCharacter()] });
		const view = renderDirector({ composer: true });
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "ArrowRight" });
		const sync = view.getByRole("switch", { name: "实时同步" });
		fireEvent.click(sync);
		expect(commands).toHaveLength(0);
		expect(sync.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(view.getByRole("button", { name: "取消" }));
		expect(view.queryByRole("button", { name: "同步草稿并开启" })).toBeNull();

		fireEvent.click(sync);
		fireEvent.click(view.getByRole("button", { name: "同步草稿并开启" }));
		expect(commands).toHaveLength(1);
		expect(sync.getAttribute("aria-checked")).toBe("false");
		receiveLayout(lastLayout());
		expect(sync.getAttribute("aria-checked")).toBe("true");

		fireEvent.click(sync);
		fireEvent.keyDown(window, { key: "ArrowRight" });
		fireEvent.click(sync);
		fireEvent.click(view.getByRole("button", { name: "丢弃草稿并开启" }));
		expect(sync.getAttribute("aria-checked")).toBe("true");
		expect(usePlayStore.getState().stageDraft).toBeNull();
		expect(commands).toHaveLength(1);
	});

	test("a fast live-sync reversal survives the earlier layout broadcast", () => {
		usePlayStore.setState({
			stageLiveSync: true,
			characters: [speakingCharacter()],
		});
		const view = renderDirector();
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "ArrowRight" });
		fireEvent.keyDown(window, { key: "ArrowLeft" });
		expect(commands).toHaveLength(2);
		receiveLayout(commands[0]!.payload);
		expect(usePlayStore.getState().stageDraft?.items[0]?.x).toBe(50);
		receiveLayout(commands[1]!.payload, 2);
		expect(usePlayStore.getState().stageDraft).toBeNull();
		expect(usePlayStore.getState().stageComposition?.items[0]?.x).toBe(50);
	});

	test("saves, loads, overwrites and deletes session presets through the existing REST endpoints", async () => {
		usePlayStore.setState({
			sessionId: "sess-1",
			characters: [speakingCharacter()],
		});
		const requests: Array<{
			url: string;
			method?: string;
			body?: Record<string, unknown>;
		}> = [];
		spyOn(globalThis, "fetch").mockImplementation((async (
			input: RequestInfo | URL,
			init?: RequestInit,
		) => {
			const body =
				typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
			requests.push({ url: String(input), method: init?.method, body });
			return Response.json({
				presets: body ? [{ ...body, id: "preset-1", updatedAt: 1 }] : [],
			});
		}) as typeof fetch);
		const view = renderDirector({ composer: true });
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "ArrowLeft" });
		fireEvent.click(view.getByRole("button", { name: "排版与机位" }));
		const input = view.getByRole("textbox", { name: "机位名称" });
		fireEvent.focusIn(input);
		Object.getOwnPropertyDescriptor(
			HTMLInputElement.prototype,
			"value",
		)?.set?.call(input, "双人机位");
		fireEvent.input(input);
		fireEvent.keyUp(input);
		expect(
			(view.getByRole("button", { name: "保存" }) as HTMLButtonElement)
				.disabled,
		).toBe(false);
		fireEvent.submit(input.closest("form")!);
		await view.findByText("双人机位");
		expect(requests[0]).toMatchObject({
			url: "/api/v1/gm/sessions/sess-1/stage-presets",
			method: "POST",
			body: {
				name: "双人机位",
				composition: usePlayStore.getState().stageDraft,
			},
		});
		fireEvent.click(view.getByRole("button", { name: "还原" }));
		fireEvent.click(view.getByRole("button", { name: "载入" }));
		expect(usePlayStore.getState().stageDraft?.items[0]?.x).toBe(49);
		fireEvent.click(view.getByRole("button", { name: "覆盖" }));
		await waitFor(() => expect(requests[1]?.body?.id).toBe("preset-1"));
		await waitFor(() =>
			expect(
				(view.getByRole("button", { name: "删除" }) as HTMLButtonElement)
					.disabled,
			).toBe(false),
		);
		fireEvent.click(view.getByRole("button", { name: "删除" }));
		await waitFor(() =>
			expect(usePlayStore.getState().stagePresets).toEqual([]),
		);
		expect(requests[2]).toMatchObject({
			url: "/api/v1/gm/sessions/sess-1/stage-presets/preset-1",
			method: "DELETE",
		});
		expect(commands).toHaveLength(0);
	});

	test("in-place player preview keeps source, overlays and borrowed scene local across both viewports", async () => {
		usePlayStore.setState({
			characters: [speakingCharacter()],
			catalogScenes: [
				{
					id: "s2",
					moduleId: "m",
					name: "雨夜船屋",
					kind: "stage",
					map: null,
					bgAssetId: null,
					sortOrder: 1,
					createdAt: 1,
				},
			],
		});
		const view = renderDirector();
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "ArrowRight" });
		const trigger = view.getByRole("button", { name: "玩家视角" });
		fireEvent.click(trigger);
		expect(trigger.getAttribute("aria-pressed")).toBe("true");
		expect(view.getByRole("toolbar", { name: "玩家视角预览" })).toBeTruthy();
		expect(view.queryByRole("dialog")).toBeNull();
		expect(
			view.getByRole("button", { name: "草稿" }).getAttribute("aria-pressed"),
		).toBe("true");
		const desktop = view.container.querySelector(
			'[data-gm-player-preview="desktop"]',
		)!;
		expect(
			desktop.querySelector('[data-canonical-mode="scaled"]'),
		).toBeTruthy();
		const actor = desktop.querySelector<HTMLElement>(
			'[data-stage-character="pc-1"]',
		)!;
		expect(actor.style.left).toBe("51%");
		fireEvent.click(view.getByRole("button", { name: "线上" }));
		expect(actor.style.left).toBe("50%");
		expect(
			within(view.getByRole("region", { name: "玩家聊天区" })).getByText("输入消息…"),
		).toBeTruthy();
		expect(
			within(desktop as HTMLElement).getByText("进行中").getAttribute("data-tone"),
		).toBe("accent");

		fireEvent.click(view.getByRole("button", { name: "显示项" }));
		fireEvent.click(view.getByRole("switch", { name: "玩家 HUD" }));
		fireEvent.click(view.getByRole("switch", { name: "立绘名牌" }));
		expect(
			Boolean(
				within(desktop as HTMLElement).queryByRole("heading", {
					name: "弗兰克餐馆 · 街景",
				}),
			),
		).toBe(false);
		expect(actor.querySelector("[data-stage-nameplate]")).toBeNull();
		fireEvent.click(view.getByRole("switch", { name: "玩家 HUD" }));
		fireEvent.click(view.getByRole("switch", { name: "聊天安全区" }));
		expect(view.queryByRole("region", { name: "玩家聊天区" })).toBeNull();
		fireEvent.click(view.getByRole("switch", { name: "聊天安全区" }));

		fireEvent.keyDown(
			view.getByRole("combobox", { name: "场景 · 弗兰克餐馆 · 街景" }),
			{ key: "Enter" },
		);
		fireEvent.click(
			await view.findByRole("option", { name: "场景 · 雨夜船屋" }),
		);
		expect(view.getByText("仅试景：雨夜船屋")).toBeTruthy();
		expect(usePlayStore.getState().scene?.id).toBe("s1");
		expect(view.getByRole("heading", { name: "雨夜船屋" })).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "恢复当前场景" }));

		fireEvent.click(view.getByRole("button", { name: "手机竖屏" }));
		const phone = view.container.querySelector("[data-gm-preview-phone]")!;
		expect(phone.querySelector('[data-canonical-mode="aspect"]')).toBeTruthy();
		expect(phone.querySelector('[data-gm-preview-chat="mobile"]')).toBeTruthy();
		fireEvent.keyDown(window, { key: "Escape" });
		expect(trigger.getAttribute("aria-pressed")).toBe("false");
		expect(
			view.container.querySelector("[data-gm-director-stage]"),
		).toBeTruthy();
		expect(usePlayStore.getState().stageDraft).not.toBeNull();
		expect(commands).toHaveLength(0);
	});

	test("player preview uses public NPC state and excludes unpublished and private messages", () => {
		const npc = sampleCharacter("npc", "七味桐桐", "npc");
		const privateState = {
			schemaVersion: 1,
			sessionId: "s1",
			characterId: "npc",
			hp: 17,
			maxHp: 25,
			mp: 8,
			maxMp: 10,
			san: 55,
			maxSan: 99,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
		};
		const makeMessage = (id: string, body: string): ChatMessage => ({
			id,
			sortKey: 1,
			body,
			speakerName: npc.name,
			speakerRoleLabel: "NPC",
			time: "21:00",
			avatarInitials: "七",
			avatarBg: "",
			avatarFg: "",
			tone: "ic",
		});
		usePlayStore.setState({
			characters: [{ ...npc, state: privateState, publicState: null }],
			stageComposition: {
				mode: "custom",
				emphasizeSpeaker: false,
				items: [
					{
						characterId: "npc",
						x: 50,
						y: 2,
						scale: 1,
						flipX: false,
						zIndex: 10,
					},
				],
			},
			messages: [
				makeMessage("public", "公开对白"),
				{
					...makeMessage("private", "主持人私有对白"),
					hidden: true,
					gmVisible: true,
				},
				{ ...makeMessage("pending", "待放行对白"), pending: true },
			],
		});
		const view = renderDirector();
		fireEvent.click(view.getByRole("button", { name: "玩家视角" }));
		expect(view.getAllByText("公开对白")).toHaveLength(2);
		expect(view.queryByText("主持人私有对白")).toBeNull();
		expect(view.queryByText("待放行对白")).toBeNull();
		const plate = view.container.querySelector("[data-stage-nameplate]");
		expect(plate?.textContent).not.toContain("17/25");
		expect(plate?.className).toContain("bottom-1");
	});

	test("loads the module's player slots in isolation and honors the forced default", async () => {
		const manifest = ThemeManifest.parse({
			formatVersion: 1,
			apiVersion: THEME_API_VERSION,
			id: "demo.player",
			name: "Player",
			version: "1.0.0",
			entry: "bundle.js",
			bundleHash: `sha256:${"0".repeat(64)}`,
			tokens: { "md-primary": "green" },
		});
		const playerTheme: themeLoader.LoadedTheme = {
			id: manifest.id,
			manifest,
			version: manifest.version,
			baseUrl: "/theme",
			definition: {
				slots: {
					"play.stage": ({ nodes }) => (
						<div data-testid="plugin-stage">
							{nodes.portrait}
							{nodes.sceneInfo}
							{nodes.dialogue}
						</div>
					),
				},
			},
		};
		const gmTheme: themeLoader.LoadedTheme = {
			...playerTheme,
			id: "demo.gm",
			definition: { slots: {} },
		};
		const load = spyOn(themeLoader, "loadTheme").mockResolvedValue(playerTheme);
		usePlayStore.setState({
			themeId: playerTheme.id,
			characters: [speakingCharacter()],
		});
		function ThemeProbe() {
			return <output data-testid="gm-theme">{useTheme().theme?.id}</output>;
		}
		const console = (
			<ThemeContext.Provider
				value={{ theme: gmTheme, loading: false, error: null }}
			>
				<GmStageProvider>
					<ThemeProbe />
					<GmPlayerPreviewTrigger />
					<GmWorkbenchStage />
				</GmStageProvider>
			</ThemeContext.Provider>
		);
		const view = render(console);
		expect(load).not.toHaveBeenCalled();
		fireEvent.click(view.getByRole("button", { name: "玩家视角" }));
		await view.findByTestId("plugin-stage");
		expect(load).toHaveBeenCalledWith(playerTheme.id);
		expect(view.getByTestId("gm-theme").textContent).toBe(gmTheme.id);
		expect(
			view
				.getByTestId("plugin-stage")
				.closest<HTMLElement>("[data-cogm-theme]")
				?.style.getPropertyValue("--color-md-primary"),
		).toBe("green");
		expect(
			document.documentElement.style.getPropertyValue("--color-md-primary"),
		).toBe("");
		view.unmount();
		const before = window.location.href;
		try {
			window.history.replaceState(null, "", "?theme=default");
			load.mockClear();
			const forced = render(console);
			fireEvent.click(forced.getByRole("button", { name: "玩家视角" }));
			expect(forced.queryByTestId("plugin-stage")).toBeNull();
			expect(load).not.toHaveBeenCalled();
		} finally {
			window.history.replaceState(null, "", before);
		}
	});

	test("portraitless players appear as editing nameplates and remain invisible when quiet or previewing", () => {
		usePlayStore.setState({
			characters: [
				speakingCharacter(),
				{ ...sampleCharacter("yumi", "由美", "pc"), portraits: [] },
			],
		});
		const view = renderDirector({ composer: true });
		expect(
			view.container.querySelector('[data-stage-character="yumi"]'),
		).toBeNull();
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		expect(
			view.container.querySelector('[data-stage-character="yumi"]')
				?.textContent,
		).toBe("由美");
		fireEvent.click(view.getByRole("button", { name: "玩家视角" }));
		expect(
			view.container.querySelector('[data-stage-character="yumi"]'),
		).toBeNull();
	});

	test("ended stage cannot mutate compositions and opens read-only live preview", () => {
		usePlayStore.setState({
			status: "ended",
			characters: [speakingCharacter()],
		});
		const view = renderDirector({ composer: true });
		selectPortrait(view.getByRole("img", { name: "林婉" }));
		fireEvent.keyDown(window, { key: "Delete" });
		expect(view.container.querySelector("[data-gm-context-pill]")).toBeNull();
		expect(
			(view.getByRole("switch", { name: "实时同步" }) as HTMLButtonElement)
				.disabled,
		).toBe(true);
		fireEvent.click(view.getByRole("button", { name: "玩家视角" }));
		expect(
			view
				.getByRole("button", { name: "玩家桌面" })
				.getAttribute("aria-pressed"),
		).toBe("true");
		expect(view.queryByRole("button", { name: "草稿" })).toBeNull();
		expect(view.queryByRole("button", { name: /同步放映/ })).toBeNull();
		expect(usePlayStore.getState().stageDraft).toBeNull();
		expect(commands).toHaveLength(0);
	});

	test("mobile requires tap-to-select and shows a single draft bar with inline controls", () => {
		mockViewport(false);
		usePlayStore.setState({
			characters: [
				speakingCharacter(),
				sampleCharacter("npc-1", "神秘侦探", "npc"),
			],
		});
		const view = renderDirector();
		const portrait = view.getByRole("img", { name: "林婉" });
		mockStageDimensions(view.container);
		selectPortrait(portrait);
		fireEvent.pointerMove(window, { pointerId: 1, clientX: 400, clientY: 300 });
		fireEvent.pointerUp(window, { pointerId: 1 });
		expect(usePlayStore.getState().stageDraft).toBeNull();
		const sheet = within(view.getByRole("region", { name: "舞台编排" }));
		expect(sheet.getByRole("slider", { name: "Y" })).toBeTruthy();
		selectPortrait(portrait, 2);
		fireEvent.pointerMove(window, {
			pointerId: 2,
			clientX: 430,
			clientY: 300,
			altKey: true,
		});
		fireEvent.pointerUp(window, { pointerId: 2 });
		expect(view.getAllByRole("button", { name: "同步放映" })).toHaveLength(1);
		expect(view.getByText("草稿 · 1 处改动")).toBeTruthy();
		fireEvent.click(sheet.getByRole("button", { name: "演员名单" }));
		fireEvent.click(sheet.getByRole("button", { name: "上台" }));
		expect(usePlayStore.getState().stageDraft?.items).toHaveLength(2);
		fireEvent.click(sheet.getByRole("button", { name: "排版机位" }));
		expect(sheet.getByRole("button", { name: "清空舞台" })).toBeTruthy();
		expect(sheet.getByRole("switch", { name: "实时同步" })).toBeTruthy();
	});

	test("fitCanonicalStage preserves exact 16:9 aspect ratio via contain scaling", () => {
		expect(fitCanonicalStage(0, 800)).toBeNull();
		expect(fitCanonicalStage(1440, 0)).toBeNull();

		const exact = fitCanonicalStage(
			CANONICAL_STAGE_WIDTH,
			CANONICAL_STAGE_HEIGHT,
		);
		expect(exact).toEqual({ width: 1440, height: 810, scale: 1 });

		// Width-constrained (e.g. 1440x800 laptop left of chat ~1000x700)
		const narrow = fitCanonicalStage(1000, 700);
		expect(narrow?.width).toBeCloseTo(1000, 4);
		expect(narrow?.height).toBeCloseTo(562.5, 4);
		expect((narrow?.width ?? 0) / (narrow?.height ?? 1)).toBeCloseTo(16 / 9, 5);

		// Height-constrained (e.g. wide 1920x840 fullscreen below dock)
		const wide = fitCanonicalStage(1920, 840);
		expect(wide?.height).toBeCloseTo(840, 4);
		expect(wide?.width).toBeCloseTo((840 * 16) / 9, 4);
		expect((wide?.width ?? 0) / (wide?.height ?? 1)).toBeCloseTo(16 / 9, 5);
	});

	test("PortraitLayer keeps identical coordinates and bottom-edge overlay nameplates across desktop and mobile", () => {
		const pc = sampleCharacter("pc-1", "林婉", "pc");
		pc.state = {
			schemaVersion: 1,
			sessionId: "s1",
			characterId: "pc-1",
			hp: 10,
			maxHp: 12,
			mp: 8,
			maxMp: 10,
			san: 55,
			maxSan: 60,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
		};
		const npc = sampleCharacter("npc-1", "礼帽男子", "npc");
		usePlayStore.setState({
			characters: [pc, npc],
			stageComposition: {
				mode: "custom",
				emphasizeSpeaker: false,
				items: [
					{
						characterId: "pc-1",
						x: 8,
						y: 0,
						scale: 1.4,
						flipX: false,
						zIndex: 10,
					},
					{
						characterId: "npc-1",
						x: 92,
						y: 0,
						scale: 1.4,
						flipX: true,
						zIndex: 12,
					},
				],
			},
		});

		const desktop = render(<PortraitLayer showNameplate />);
		const desktopLayer = desktop.container.querySelector<HTMLElement>(
			"[data-stage-portrait-layer]",
		);
		expect(desktopLayer?.style.bottom).toBe(
			`${CANONICAL_PORTRAIT_BOTTOM_PCT}%`,
		);
		const desktopPc = desktop.container.querySelector<HTMLElement>(
			'[data-stage-character="pc-1"]',
		);
		const desktopNpc = desktop.container.querySelector<HTMLElement>(
			'[data-stage-character="npc-1"]',
		);
		// PC with 3 bars and NPC without bars stay anchored on the exact same baseline
		expect(desktopPc?.style.bottom).toBe("0%");
		expect(desktopNpc?.style.bottom).toBe("0%");
		// Nameplate is overlaid absolutely inside portrait box (never pushes image in flex flow)
		const pcNameplate = desktopPc?.querySelector("[data-stage-nameplate]");
		expect(pcNameplate?.className).toContain("absolute");
		expect(pcNameplate?.className).toContain("bottom-1");
		expect(pcNameplate?.textContent).toContain("HP");
		// Flipping NPC does not flip its nameplate
		expect(desktopNpc?.querySelector("img")?.className).toContain(
			"-scale-x-100",
		);
		expect(
			desktopNpc?.querySelector("[data-stage-nameplate]")?.className,
		).not.toContain("-scale-x-100");
		desktop.unmount();

		// Compact mobile layer keeps identical coordinates & scale without clamping distortion
		const mobile = render(<PortraitLayer compact showNameplate />);
		const mobileLayer = mobile.container.querySelector<HTMLElement>(
			"[data-stage-portrait-layer]",
		);
		expect(mobileLayer?.style.bottom).toBe(`${CANONICAL_PORTRAIT_BOTTOM_PCT}%`);
		expect(
			mobile.container.querySelector<HTMLElement>(
				'[data-stage-character="pc-1"]',
			)?.style.left,
		).toBe("8%");
		expect(
			mobile.container.querySelector<HTMLElement>(
				'[data-stage-character="npc-1"]',
			)?.style.left,
		).toBe("92%");
		mobile.rerender(<PortraitLayer compact compactFootline showNameplate />);
		const compactPlates = mobile.container.querySelectorAll("[data-stage-nameplate]");
		expect(compactPlates[0]?.textContent).toBe("林婉");
		expect(compactPlates[1]?.textContent).toBe("礼帽男子");
		expect(compactPlates[0]?.firstElementChild?.className).toBe(
			compactPlates[1]?.firstElementChild?.className ?? "",
		);
	});

	test("PortraitLayer renders custom coordinates, flips image only, and preserves manual z-order during speaker focus", () => {
		usePlayStore.setState({
			characters: [
				sampleCharacter("pc-1", "林婉", "pc"),
				sampleCharacter("npc-1", "礼帽男子", "npc"),
			],
			messages: [
				{
					id: "m1",
					sortKey: 1,
					speakerName: "林婉",
					speakerRoleLabel: "PC",
					avatarInitials: "林",
					avatarBg: "",
					avatarFg: "",
					time: "20:00",
					body: "你好",
					tone: "ic",
				},
			],
			stageComposition: {
				mode: "custom",
				emphasizeSpeaker: true,
				items: [
					{
						characterId: "pc-1",
						x: 25,
						y: 10,
						scale: 1.2,
						flipX: false,
						zIndex: 10,
					},
					{
						characterId: "npc-1",
						x: 75,
						y: -5,
						scale: 0.9,
						flipX: true,
						zIndex: 20,
					},
				],
			},
		});

		const view = render(<PortraitLayer audience="player" showNameplate />);
		const pcSlot = view.container.querySelector<HTMLElement>(
			'[data-stage-character="pc-1"]',
		);
		const npcSlot = view.container.querySelector<HTMLElement>(
			'[data-stage-character="npc-1"]',
		);
		expect(pcSlot?.style.left).toBe("25%");
		expect(pcSlot?.style.bottom).toBe("10%");
		// Speaking pc-1 must NOT override npc-1's higher manual zIndex
		expect(pcSlot?.style.zIndex).toBe("10");
		expect(npcSlot?.style.zIndex).toBe("20");
		// Speaker focus filters the portrait image independently of its nameplate.
		expect(npcSlot?.classList.contains("brightness-55")).toBe(false);
		expect(npcSlot?.className).not.toMatch(/\bopacity-\d+/);
		// Flip applies to the portrait <img>, NOT the whole slot containing nameplate text
		const npcImg = npcSlot?.querySelector("img");
		expect(npcImg?.className).toContain("brightness-55");
		expect(npcImg?.className).toContain("saturate-75");
		expect(npcImg?.className).toContain("-scale-x-100");
		expect(npcSlot?.className).not.toContain("-scale-x-100");
	});
});
