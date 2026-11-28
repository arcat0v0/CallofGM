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
import { GmChatPanel } from "../src/features/gm-console/gm-chat-panel";
import {
	clampOrbPosition,
	clampWindowRect,
	computeDefaultFloatingLayout,
	computeDefaultToolRect,
	GM_CORE_WINDOW_IDS,
	GM_FLOAT_MARGIN,
	GM_FLOAT_STORAGE_KEY,
	GM_FLOAT_TOP_SAFE,
	GM_ORB_SIZE,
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
	return (
		<GmFloatingProvider
			hasActiveTool={activeTool !== null}
			onResetExtra={closeTool}
		>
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
				<TestWorkbench voice={voice} />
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
		expect(layout.chat.orbX).toBe(1440 - GM_FLOAT_MARGIN - GM_ORB_SIZE);
		expect(layout.queue.y - (layout.phase.y + layout.phase.h)).toBeGreaterThanOrEqual(
			12,
		);
		expect(layout.roster.y - (layout.queue.y + layout.queue.h)).toBeGreaterThanOrEqual(
			12,
		);
		expect(layout.bgm.y - (layout.roster.y + layout.roster.h)).toBeGreaterThanOrEqual(
			12,
		);
		expect(layout.bgm.y + layout.bgm.h).toBeLessThanOrEqual(900 - GM_FLOAT_MARGIN);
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
});

describe("GM floating window interactions", () => {
	test("desktop starts as 5 circular orbs, supports drag, in-place orb collapse, orb drag, tool orb, and one-click reset", async () => {
		const view = renderWorkbench(true);

		// Scheme B default: all 5 core windows collapsed as circular orbs, reset disabled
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
		fireEvent.click(view.getByRole("button", { name: "场景" }));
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

		// Click 全展 -> expands all 5 core windows cleanly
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
