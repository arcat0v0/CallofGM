import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { SnapshotCharacter } from "@cogm/shared";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { GmChatPanel } from "../src/features/gm-console/gm-chat-panel";
import {
	clampLayoutToViewport,
	clampOrbPosition,
	clampWindowRect,
	computeDefaultFloatingLayout,
	computeDefaultToolRect,
	GM_CORE_WINDOW_IDS,
	GM_FLOAT_GAP,
	GM_FLOAT_MARGIN,
	GM_FLOAT_STORAGE_KEY,
	GM_FLOAT_TOP_SAFE,
	GM_ORB_SIZE,
	GM_ORB_STEP,
	GmFloatingProvider,
	loadPersistedFloatingLayout,
	savePersistedFloatingLayout,
	snapWindowHorizontal,
} from "../src/features/gm-console/gm-floating-layout";
import {
	GmFloatingSnapGuides,
	GmLayoutControls,
} from "../src/features/gm-console/gm-floating-window";
import { GmPanel } from "../src/features/gm-console/gm-panel";
import { GmStageProvider } from "../src/features/gm-console/gm-stage-context";
import {
	GmToolProvider,
	useGmTool,
} from "../src/features/gm-console/gm-tool-context";
import { GmToolDock } from "../src/features/gm-console/gm-tool-dock";
import { VoiceController } from "../src/features/voice/voice-controller";
import { usePlayStore } from "../src/stores/play-store";

function createMatchMedia(matchesDesktop: boolean) {
	return (query: string) =>
		({
			matches: query.includes("1024") ? matchesDesktop : false,
			media: query,
			onchange: null,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			addListener: () => undefined,
			removeListener: () => undefined,
			dispatchEvent: () => false,
		}) as unknown as MediaQueryList;
}

function sampleCharacter(
	overrides: Partial<SnapshotCharacter> = {},
): SnapshotCharacter {
	return {
		characterId: "c1",
		name: "御剑镜",
		kind: "pc",
		ruleId: "coc7e",
		currentExpressionKey: "default",
		state: {
			schemaVersion: 1,
			sessionId: "s-float",
			characterId: "c1",
			hp: 10,
			maxHp: 12,
			mp: 8,
			maxMp: 10,
			san: 62,
			maxSan: 99,
			statuses: [],
			tags: [],
			growthMarks: [],
			hiddenGrowthMarks: [],
		},
		portraits: [],
		claim: null,
		...overrides,
	};
}

function TestWorkbench({ voice }: { voice: VoiceController }) {
	const { activeTool, closeTool } = useGmTool();
	const [hidden, setHidden] = useState(false);
	return (
		<GmFloatingProvider
			hasActiveTool={activeTool !== null}
			onResetExtra={closeTool}
			hiddenForPreview={hidden}
		>
			<button type="button" onClick={() => setHidden((value) => !value)}>
				Toggle preview
			</button>
			<GmLayoutControls />
			<GmPanel />
			<GmChatPanel />
			<GmToolDock voice={voice} />
			<GmFloatingSnapGuides />
		</GmFloatingProvider>
	);
}

function renderWorkbench(desktop = true) {
	Object.defineProperty(window, "innerWidth", {
		configurable: true,
		value: desktop ? 1440 : 390,
	});
	Object.defineProperty(window, "innerHeight", {
		configurable: true,
		value: desktop ? 900 : 844,
	});
	window.matchMedia = createMatchMedia(desktop);

	const voice = new VoiceController();
	const root = createRootRoute();
	const route = createRoute({
		getParentRoute: () => root,
		path: "/gm/session/$sessionId",
		component: () => (
			<GmToolProvider>
				<GmStageProvider>
					<TestWorkbench voice={voice} />
				</GmStageProvider>
			</GmToolProvider>
		),
	});
	const router = createRouter({
		routeTree: root.addChildren([route]),
		history: createMemoryHistory({
			initialEntries: ["/gm/session/s-float"],
		}),
	});
	return render(<RouterProvider router={router} />);
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
	window.localStorage.removeItem(GM_FLOAT_STORAGE_KEY);
	usePlayStore.getState().reset();
	usePlayStore.setState({
		sessionId: "s-float",
		moduleId: "m-float",
		status: "active",
		phase: "free_discussion",
		characters: [sampleCharacter()],
		catalogScenes: [
			{
				id: "sc-1",
				moduleId: "m-float",
				name: "午夜书房",
				kind: "stage",
				map: null,
				bgAssetId: null,
				sortOrder: 0,
				createdAt: 1,
			},
		],
	});
});

afterEach(() => {
	window.localStorage.removeItem(GM_FLOAT_STORAGE_KEY);
	window.matchMedia = originalMatchMedia;
	usePlayStore.getState().reset();
});

describe("GM floating window geometry & persistence", () => {
	test("defaults to Scheme B collapsed perimeter orbs with >=12px expanded gutters", () => {
		const layout = computeDefaultFloatingLayout({ width: 1440, height: 900 });
		for (const id of GM_CORE_WINDOW_IDS) {
			expect(layout[id].collapsed).toBe(true);
		}
		expect(layout.phase.orbX).toBe(GM_FLOAT_MARGIN);
		expect(GM_CORE_WINDOW_IDS).toEqual([
			"stage",
			"phase",
			"queue",
			"roster",
			"bgm",
			"chat",
		]);
		expect(layout.stage.orbY).toBe(GM_FLOAT_TOP_SAFE);
		expect(layout.stage.y).toBe(layout.chat.y);
		expect(layout.stage.w).toBe(268);
		expect(layout.stage.h).toBe(488);
		expect(layout.chat.orbX).toBe(1440 - GM_FLOAT_MARGIN - GM_ORB_SIZE);
		expect(
			layout.queue.y - (layout.phase.y + layout.phase.h),
		).toBeGreaterThanOrEqual(12);
		expect(
			layout.roster.y - (layout.queue.y + layout.queue.h),
		).toBeGreaterThanOrEqual(12);
		expect(
			layout.bgm.y - (layout.roster.y + layout.roster.h),
		).toBeGreaterThanOrEqual(12);
		expect(layout.bgm.y + layout.bgm.h).toBeLessThanOrEqual(
			900 - GM_FLOAT_MARGIN,
		);
		// Collision-aware compact tool spawns clear of expanded left-rail windows
		const toolBesideLeft = computeDefaultToolRect(
			{ width: 1440, height: 900 },
			false,
			GM_FLOAT_TOP_SAFE,
			layout.roster.x + layout.roster.w,
		);
		expect(toolBesideLeft.x).toBeGreaterThanOrEqual(
			layout.roster.x + layout.roster.w + 12,
		);
	});

	test("budgets enough height for the auto-height phase, queue, and BGM cards", () => {
		const layout = computeDefaultFloatingLayout({ width: 1440, height: 900 });
		expect(layout.phase.h).toBeGreaterThanOrEqual(108);
		expect(layout.queue.h).toBeGreaterThanOrEqual(88);
		expect(layout.bgm.h).toBeGreaterThanOrEqual(156);
	});

	test("keeps an open window in the left rail after preceding orbs wrap", () => {
		const viewport = { width: 1440, height: 960 };
		const layout = computeDefaultFloatingLayout(viewport);
		layout.stage.collapsed = false;
		layout.phase.customPositioned = true;
		layout.phase.orbY = 392;
		layout.bgm.collapsed = false;

		const { stage, phase, queue, roster, bgm } = clampLayoutToViewport(
			layout,
			viewport,
		);
		expect(phase).toEqual(layout.phase);
		expect(stage.y).toBe(phase.orbY + GM_ORB_SIZE + GM_FLOAT_GAP);
		expect(queue.orbX).toBe(GM_FLOAT_MARGIN + GM_ORB_STEP);
		expect(queue.orbY).toBe(GM_FLOAT_TOP_SAFE);
		expect(roster.orbX).toBe(queue.orbX);
		expect(roster.orbY).toBe(queue.orbY + GM_ORB_STEP);
		expect(bgm.x).toBe(GM_FLOAT_MARGIN);
		expect(bgm.y).toBe(roster.orbY + GM_ORB_STEP);
		expect(bgm.y + bgm.h + GM_FLOAT_GAP).toBeLessThanOrEqual(phase.orbY);
	});

	test("clamps windows and orbs inside viewport bounds and snaps near outer edges", () => {
		const clampedWin = clampWindowRect(
			{ x: -120, y: 12, w: 300, h: 400 },
			{ width: 1280, height: 720 },
		);
		expect(clampedWin.x).toBe(GM_FLOAT_MARGIN);
		expect(clampedWin.y).toBe(GM_FLOAT_TOP_SAFE);

		const clampedOrb = clampOrbPosition(2000, 1200, {
			width: 1280,
			height: 720,
		});
		expect(clampedOrb.orbX).toBe(1280 - GM_ORB_SIZE - GM_FLOAT_MARGIN);
		expect(clampedOrb.orbY).toBe(720 - GM_ORB_SIZE - GM_FLOAT_MARGIN);

		expect(snapWindowHorizontal(28, 280, 1440)).toEqual({
			x: GM_FLOAT_MARGIN,
			snappedEdge: "left",
		});
		expect(snapWindowHorizontal(1440 - 20 - 280 - 10, 280, 1440)).toEqual({
			x: 1440 - GM_FLOAT_MARGIN - 280,
			snappedEdge: "right",
		});
		expect(snapWindowHorizontal(420, 280, 1440)).toEqual({
			x: 420,
			snappedEdge: null,
		});
	});

	test("persists custom layout to storage and re-clamps on narrower viewport restore", () => {
		const store = new Map<string, string>();
		const mockStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => {
				store.set(k, v);
			},
			removeItem: (k: string) => {
				store.delete(k);
			},
		};
		const layout = computeDefaultFloatingLayout({ width: 1920, height: 1080 });
		layout.chat.collapsed = false;
		layout.chat.x = 1580;
		layout.chat.y = 120;
		layout.chat.customPositioned = true;
		savePersistedFloatingLayout(layout, true, mockStorage);

		const restored = loadPersistedFloatingLayout(
			{ width: 1280, height: 720 },
			mockStorage,
		);
		expect(restored.dirty).toBe(true);
		expect(restored.layout.chat.collapsed).toBe(false);
		expect(restored.layout.chat.x + restored.layout.chat.w).toBeLessThanOrEqual(
			1280 - GM_FLOAT_MARGIN,
		);
	});

	test("merges the stage aperture into v1 storage without colliding with older orbs", () => {
		const viewport = { width: 1440, height: 900 };
		const layout = computeDefaultFloatingLayout(viewport);
		const { stage: _stage, ...oldWindows } = layout;
		oldWindows.phase = { ...oldWindows.phase, orbY: GM_FLOAT_TOP_SAFE };
		const storage = {
			getItem: () =>
				JSON.stringify({ version: 1, dirty: true, windows: oldWindows }),
		};
		const { layout: restored } = loadPersistedFloatingLayout(viewport, storage);
		expect(restored.stage).toEqual(layout.stage);
		expect(restored.phase.orbY).toBe(GM_FLOAT_TOP_SAFE + 56);
	});
});

describe("GM floating window interactions", () => {
	test("desktop starts as six circular orbs, supports drag, in-place orb collapse, orb drag, tool orb, and one-click reset", async () => {
		const view = renderWorkbench(true);

		// All core windows start collapsed, with reset disabled.
		await waitFor(() => {
			for (const id of GM_CORE_WINDOW_IDS) {
				expect(document.querySelector(`[data-gm-orb="${id}"]`)).not.toBeNull();
				expect(document.querySelector(`[data-gm-window="${id}"]`)).toBeNull();
			}
		});
		const resetBtn = view.container.querySelector<HTMLButtonElement>(
			"[data-gm-reset-layout]",
		)!;
		expect(resetBtn.disabled).toBe(true);

		// Click roster orb -> expands floating window
		const rosterOrb = document.querySelector<HTMLButtonElement>(
			'[data-gm-orb="roster"]',
		)!;
		fireEvent.pointerDown(rosterOrb, { button: 0, clientX: 40, clientY: 220 });
		fireEvent.pointerUp(window, { clientX: 40, clientY: 220 });

		const rosterWin = await waitFor(() => {
			const el = document.querySelector<HTMLElement>(
				'[data-gm-window="roster"]',
			);
			expect(el).not.toBeNull();
			return el!;
		});
		expect(resetBtn.disabled).toBe(false);

		// Drag roster window to custom location (500, 260)
		const dragHandle = rosterWin.querySelector<HTMLElement>(
			'[data-gm-drag-handle="roster"]',
		)!;
		const startLeft = Number.parseFloat(rosterWin.style.left);
		const startTop = Number.parseFloat(rosterWin.style.top);
		fireEvent.pointerDown(dragHandle, {
			button: 0,
			clientX: 100,
			clientY: 200,
		});
		fireEvent.pointerMove(window, { clientX: 520, clientY: 280 });
		fireEvent.pointerUp(window, { clientX: 520, clientY: 280 });
		expect(Number.parseFloat(rosterWin.style.left)).toBe(startLeft + 420);
		expect(Number.parseFloat(rosterWin.style.top)).toBe(startTop + 80);

		// Collapse roster in-place -> becomes circular orb at dragged position
		const collapseBtn = rosterWin.querySelector<HTMLButtonElement>(
			'[data-gm-collapse="roster"]',
		)!;
		fireEvent.click(collapseBtn);
		const collapsedOrb = await waitFor(() => {
			const el = document.querySelector<HTMLButtonElement>(
				'[data-gm-orb="roster"]',
			);
			expect(el).not.toBeNull();
			return el!;
		});
		expect(Number.parseFloat(collapsedOrb.style.left)).toBe(startLeft + 420);
		expect(Number.parseFloat(collapsedOrb.style.top)).toBe(startTop + 80);

		// Dragging the orb (>5px) moves it WITHOUT expanding the window
		fireEvent.pointerDown(collapsedOrb, {
			button: 0,
			clientX: 460,
			clientY: 300,
		});
		fireEvent.pointerMove(window, { clientX: 560, clientY: 340 });
		fireEvent.pointerUp(window, { clientX: 560, clientY: 340 });
		expect(document.querySelector('[data-gm-window="roster"]')).toBeNull();
		expect(Number.parseFloat(collapsedOrb.style.left)).toBe(
			startLeft + 420 + 100,
		);

		// Open Scene tool -> renders as draggable/collapsible floating tool window
		fireEvent.click(view.getByRole("button", { name: "场景与地图" }));
		const toolWin = await waitFor(() => {
			const el = document.querySelector<HTMLElement>('[data-gm-window="tool"]');
			expect(el).not.toBeNull();
			return el!;
		});
		// Collapse tool window into a circular orb too
		fireEvent.click(
			toolWin.querySelector<HTMLButtonElement>('[data-gm-collapse="tool"]')!,
		);
		await waitFor(() => {
			expect(document.querySelector('[data-gm-orb="tool"]')).not.toBeNull();
		});
		// Clicking the scene shortcut restores a collapsed switcher in one step.
		const sceneButton = view.getByRole("button", { name: "场景与地图" });
		expect(sceneButton.getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(sceneButton);
		await waitFor(() => {
			expect(document.querySelector('[data-gm-window="tool"]')).not.toBeNull();
		});
		expect(sceneButton.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(
			document.querySelector<HTMLButtonElement>('[data-gm-collapse="tool"]')!,
		);

		// Click 全展 to expand all six windows.
		const toggleAll = view.container.querySelector<HTMLButtonElement>(
			"[data-gm-toggle-all]",
		)!;
		fireEvent.click(toggleAll);
		await waitFor(() => {
			for (const id of GM_CORE_WINDOW_IDS) {
				expect(
					document.querySelector(`[data-gm-window="${id}"]`),
				).not.toBeNull();
			}
		});
		expect(toggleAll.textContent).toContain("全收");
		const left = GM_CORE_WINDOW_IDS.filter((id) => id !== "chat").map(
			(id) => document.querySelector<HTMLElement>(`[data-gm-window="${id}"]`)!,
		);
		for (let index = 1; index < left.length; index++) {
			const previous = left[index - 1]!;
			expect(parseFloat(left[index]!.style.top)).toBeGreaterThanOrEqual(
				parseFloat(previous.style.top) +
					parseFloat(
						previous.style.height === "auto"
							? previous.style.maxHeight
							: previous.style.height,
					) +
					12,
			);
		}
		const bgm = left.at(-1)!;
		expect(
			parseFloat(bgm.style.top) + parseFloat(bgm.style.maxHeight),
		).toBeLessThanOrEqual(window.innerHeight - GM_FLOAT_MARGIN);

		// Click 恢复默认 -> restores Scheme B orbs, closes active tool, disables reset, clears storage
		fireEvent.click(resetBtn);
		await waitFor(() => {
			for (const id of GM_CORE_WINDOW_IDS) {
				expect(document.querySelector(`[data-gm-orb="${id}"]`)).not.toBeNull();
				expect(document.querySelector(`[data-gm-window="${id}"]`)).toBeNull();
			}
			expect(document.querySelector('[data-gm-window="tool"]')).toBeNull();
			expect(document.querySelector('[data-gm-orb="tool"]')).toBeNull();
		});
		expect(resetBtn.disabled).toBe(true);
		expect(window.localStorage.getItem(GM_FLOAT_STORAGE_KEY)).toBeNull();
	});

	test("expands the BGM card below the four untouched orbs", async () => {
		renderWorkbench();
		const bgmOrb = await waitFor(() => {
			const orb = document.querySelector<HTMLElement>('[data-gm-orb="bgm"]');
			expect(orb).toBeTruthy();
			return orb!;
		});
		fireEvent.click(bgmOrb);

		const aboveBgm = ["stage", "phase", "queue", "roster"];
		for (const [index, id] of aboveBgm.entries()) {
			const orb = document.querySelector<HTMLElement>(
				`[data-gm-orb="${id}"]`,
			)!;
			expect(parseFloat(orb.style.left)).toBe(GM_FLOAT_MARGIN);
			expect(parseFloat(orb.style.top)).toBe(
				GM_FLOAT_TOP_SAFE + index * GM_ORB_STEP,
			);
		}
		const bgm = document.querySelector<HTMLElement>('[data-gm-window="bgm"]')!;
		expect(parseFloat(bgm.style.top)).toBe(
			GM_FLOAT_TOP_SAFE + aboveBgm.length * GM_ORB_STEP,
		);
		expect(bgm.style.height).toBe("auto");
		expect(parseFloat(bgm.style.maxHeight)).toBeGreaterThanOrEqual(156);
	});

	test("flows past a dragged stage orb with a single gutter when expanding phase", async () => {
		renderWorkbench();
		const stage = await waitFor(() => {
			const orb = document.querySelector<HTMLElement>('[data-gm-orb="stage"]');
			expect(orb).toBeTruthy();
			return orb!;
		});
		const stageY = 320;
		fireEvent.pointerDown(stage, {
			button: 0,
			clientX: 40,
			clientY: GM_FLOAT_TOP_SAFE,
		});
		fireEvent.pointerMove(window, { clientX: 40, clientY: stageY });
		fireEvent.pointerUp(window, { clientX: 40, clientY: stageY });
		fireEvent.click(document.querySelector('[data-gm-orb="phase"]')!);

		const phase = document.querySelector<HTMLElement>(
			'[data-gm-window="phase"]',
		)!;
		const queue = document.querySelector<HTMLElement>('[data-gm-orb="queue"]')!;
		const roster = document.querySelector<HTMLElement>('[data-gm-orb="roster"]')!;
		const bgm = document.querySelector<HTMLElement>('[data-gm-orb="bgm"]')!;
		const queueY =
			parseFloat(phase.style.top) +
			parseFloat(phase.style.maxHeight) +
			GM_FLOAT_GAP;
		const rosterY = stageY + GM_ORB_SIZE + GM_FLOAT_GAP;
		for (const [item, y] of [
			[phase, GM_FLOAT_TOP_SAFE],
			[queue, queueY],
			[stage, stageY],
			[roster, rosterY],
			[bgm, rosterY + GM_ORB_STEP],
		] as const) {
			expect(parseFloat(item.style.left)).toBe(GM_FLOAT_MARGIN);
			expect(parseFloat(item.style.top)).toBe(y);
		}
		expect(queueY + GM_ORB_SIZE + GM_FLOAT_GAP).toBeLessThanOrEqual(
			stageY,
		);
	});

	test("shows numeric badges and reflows the untouched wing while preserving position through preview", async () => {
		const actor = sampleCharacter();
		usePlayStore.setState({
			characters: [
				sampleCharacter({ state: { ...(actor.state as object), hp: 0 } }),
			],
			stageDraft: { mode: "custom", emphasizeSpeaker: false, items: [] },
		});
		const view = renderWorkbench();
		const stageOrb = await waitFor(() => {
			const orb = document.querySelector<HTMLElement>('[data-gm-orb="stage"]');
			expect(orb).toBeTruthy();
			return orb!;
		});
		expect(
			stageOrb.querySelector('[data-slot="gm-orb-badge"]')?.textContent,
		).toBe("2");
		const rosterBadge = document.querySelector(
			'[data-gm-orb="roster"] [data-slot="gm-orb-badge"]',
		);
		expect(rosterBadge?.textContent).toBe("1");
		expect(rosterBadge?.className).toContain("bg-md-error-container");
		fireEvent.click(stageOrb);
		const stageWindow = document.querySelector<HTMLElement>(
			'[data-gm-window="stage"]',
		)!;
		const leftOrbs = ["phase", "queue", "roster", "bgm"].map(
			(id) => document.querySelector<HTMLElement>(`[data-gm-orb="${id}"]`)!,
		);
		const firstY =
			parseFloat(stageWindow.style.top) +
			parseFloat(stageWindow.style.height) +
			12;
		leftOrbs.forEach((orb, index) => {
			expect(parseFloat(orb.style.top)).toBe(firstY + index * 56);
		});
		const previousStyles = stageWindow.getAttribute("style");
		const persisted = window.localStorage.getItem(GM_FLOAT_STORAGE_KEY);

		fireEvent.click(view.getByRole("button", { name: "Toggle preview" }));
		const layer = document.querySelector<HTMLElement>(
			"[data-gm-floating-layer]",
		)!;
		expect(layer.hidden).toBe(true);
		expect(window.localStorage.getItem(GM_FLOAT_STORAGE_KEY)).toBe(persisted);
		fireEvent.click(view.getByRole("button", { name: "Toggle preview" }));
		expect(layer.hidden).toBe(false);
		expect(stageWindow.getAttribute("style")).toBe(previousStyles);
	});

	test("mobile (<1024px) keeps inline responsive layout without desktop floating portals", async () => {
		const view = renderWorkbench(false);
		await waitFor(() => {
			expect(view.getByText("桌边对话")).toBeTruthy();
			expect(view.getByText("角色状态")).toBeTruthy();
		});
		expect(document.querySelector("[data-gm-orb]")).toBeNull();
		expect(document.querySelector("[data-gm-window]")).toBeNull();
	});
});
