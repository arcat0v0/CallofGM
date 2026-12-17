import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
	defaultMapConfig,
	type SceneDoc,
	type SceneDocCollection,
	WallData,
} from "@cogm/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
	within,
} from "@testing-library/react";
import { toast } from "sonner";
import { mapEditing } from "../src/features/map/edit/edit-state";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import type { MapSession } from "../src/features/map/map-session";
import { createSceneToolSettings } from "../src/features/map/scene-tools/settings";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import {
	createScenePermissions,
	type SceneDocPatch,
	type SceneDocStore,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { SelectToolSettings } from "../src/features/map/tokens/select-tool";
import { MapToolbar } from "../src/features/map/toolbar/map-toolbar";

const GM = {
	isGm: true,
	userId: "gm",
	seatRole: null,
	characterId: null,
} as const;
const PLAYER = {
	isGm: false,
	userId: "u1",
	seatRole: "pc",
	characterId: "c1",
} as const;
const TEMPLATE_SNAPSHOT = {
	shape: "circle",
	distance: null,
	angle: 90,
	width: null,
	direction: 0,
	color: null,
	pending: null,
	selectedId: null,
} as const;

afterEach(() => {
	cleanup();
	document.body.innerHTML = "";
});

function harness(
	options: {
		actor?: typeof GM | typeof PLAYER;
		hostKind?: "session" | "module" | "preview";
	} = {},
) {
	const canvas = document.createElement("canvas");
	canvas.tabIndex = 0;
	document.body.appendChild(canvas);
	const events = new TypedEmitter<MapEngineEvents>();
	const config = defaultMapConfig();
	const walls: SceneDoc<"walls">[] = [];
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	let nextId = 1;
	let failNextUpdate: Error | null = null;

	function notify(change: SceneDocStoreChange) {
		for (const listener of [...listeners]) {
			listener(change);
		}
	}

	const source: SceneDocStore = {
		kind: "session",
		temp: null,
		permissions: createScenePermissions(options.actor ?? GM, {
			allowPlayerDrawings: true,
		}),
		getSceneId: () => "scene-1",
		getSceneName: () => "测试地图",
		getMapConfig: () => config,
		getDocs: <C extends SceneDocCollection>(collection: C) =>
			(collection === "walls"
				? walls
				: []) as unknown as readonly SceneDoc<C>[],
		getDoc: <C extends SceneDocCollection>(collection: C, id: string) =>
			(collection === "walls"
				? walls.find((doc) => doc.id === id)
				: undefined) as unknown as SceneDoc<C> | undefined,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		create: async (collection, inputs) => {
			if (collection !== "walls") {
				return [];
			}
			const created = inputs.map((input) => {
				const raw = input as Record<string, unknown>;
				return {
					...WallData.parse({ c: [0, 0, 10, 0], ...raw }),
					id: `wall-${nextId++}`,
					sort: walls.length,
					hidden: raw.hidden === true,
					createdBy: "gm",
				} as SceneDoc<"walls">;
			});
			walls.push(...created);
			notify({
				type: "docs",
				collection: "walls",
				added: created,
				updated: [],
				removedIds: [],
			});
			return created.map((doc) => doc.id);
		},
		async update<C extends SceneDocCollection>(
			collection: C,
			patches: readonly SceneDocPatch<C>[],
		) {
			if (failNextUpdate) {
				const error = failNextUpdate;
				failNextUpdate = null;
				throw error;
			}
			const updated: SceneDoc[] = [];
			for (const patch of patches as unknown as readonly Record<
				string,
				unknown
			>[]) {
				const index = walls.findIndex((wall) => wall.id === patch.id);
				if (index < 0) {
					throw new Error("missing wall");
				}
				const current = walls[index]!;
				const { id: _id, ...data } = patch;
				const next = {
					...current,
					...WallData.parse({
						...(current as unknown as Record<string, unknown>),
						...data,
					}),
				} as SceneDoc<"walls">;
				walls[index] = next;
				updated.push(next);
			}
			notify({
				type: "docs",
				collection: "walls",
				added: [],
				updated,
				removedIds: [],
			});
		},
		remove: async (collection, ids) => {
			if (collection !== "walls") {
				return;
			}
			const keep = walls.filter((wall) => !ids.includes(wall.id));
			walls.length = 0;
			walls.push(...keep);
			notify({
				type: "docs",
				collection: "walls",
				added: [],
				updated: [],
				removedIds: [...ids],
			});
		},
		dispose: () => {
			listeners.clear();
		},
	};
	const store = new LevelSceneDocStore(source);
	const engine = {
		events,
		toolMode: "select",
		canvas,
		setToolMode: (mode: string) => {
			engine.toolMode = mode;
			events.emit("tool", { mode: mode as never });
		},
		getSelection: () => [] as string[],
		setSelection: () => undefined,
		getTargets: () => [] as string[],
		setTargets: () => undefined,
		getHiddenLayers: () => [] as string[],
		setLayerVisible: () => undefined,
		fitScene: () => undefined,
		viewInfo: () => ({ screen: { width: 1024, height: 768 } }),
		config,
		colors: {
			resolveVar: () => ({ color: 0xffffff, alpha: 1 }),
		},
		focusOn: () => undefined,
		getView: () => ({ center: { x: 0, y: 0 }, scale: 1 }),
		isDestroyed: false,
		canSeeWorld: () => true,
		isTokenConcealed: () => false,
		getVisibleVision: () => [],
	};
	const sceneTools = createSceneToolSettings();
	const session = {
		engine,
		store,
		host: { kind: options.hostKind ?? "session", getRuleId: () => null },
		selectSettings: new SelectToolSettings(),
		sceneTools,
		measure: {
			templates: {
				subscribe: () => () => undefined,
				getSnapshot: () => TEMPLATE_SNAPSHOT,
			},
		},
	} as unknown as MapSession;
	return {
		canvas,
		engine,
		store,
		session,
		sceneTools,
		walls,
		setFailNextUpdate(error: Error | null) {
			failNextUpdate = error;
		},
		mutateWall(id: string, patch: Record<string, unknown>) {
			const index = walls.findIndex((wall) => wall.id === id);
			if (index < 0) throw new Error("missing wall");
			const current = walls[index]!;
			const next = {
				...current,
				...patch,
			} as SceneDoc<"walls">;
			walls[index] = next;
			notify({
				type: "docs",
				collection: "walls",
				added: [],
				updated: [next],
				removedIds: [],
			});
		},
	};
}

describe("MapToolbar history controls", () => {
	test("shows discoverable undo/redo buttons with disabled state and replays edits", async () => {
		const h = harness();
		const view = render(<MapToolbar session={h.session} variant="rail" />);
		const undo = view.getByRole("button", { name: "撤销" });
		const redo = view.getByRole("button", { name: "重做" });
		expect(undo.hasAttribute("disabled")).toBe(true);
		expect(redo.hasAttribute("disabled")).toBe(true);
		expect(undo.getAttribute("title")).toContain("Ctrl/Cmd+Z");
		expect(redo.getAttribute("title")).toContain("Ctrl/Cmd+Shift+Z");

		await act(async () => {
			await h.store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		});
		await waitFor(() => {
			expect(undo.hasAttribute("disabled")).toBe(false);
		});
		expect(redo.hasAttribute("disabled")).toBe(true);

		fireEvent.click(undo);
		await waitFor(() => expect(h.walls).toHaveLength(0));
		expect(undo.hasAttribute("disabled")).toBe(true);
		expect(redo.hasAttribute("disabled")).toBe(false);

		fireEvent.click(redo);
		await waitFor(() => expect(h.walls).toHaveLength(1));
		expect(h.walls[0]?.id).not.toBe("wall-1");
		expect(undo.hasAttribute("disabled")).toBe(false);
		expect(redo.hasAttribute("disabled")).toBe(true);
	});

	test("handles Ctrl/Cmd+Z and redo shortcuts only while the canvas is focused", async () => {
		const h = harness();
		render(<MapToolbar session={h.session} variant="rail" />);
		await act(async () => {
			await h.store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
		});
		h.canvas.focus();

		fireEvent.keyDown(h.canvas, {
			key: "z",
			ctrlKey: true,
			repeat: true,
		});
		await Promise.resolve();
		expect(h.walls).toHaveLength(1);

		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await waitFor(() => expect(h.walls).toHaveLength(0));

		fireEvent.keyDown(h.canvas, {
			key: "Z",
			ctrlKey: true,
			shiftKey: true,
		});
		await waitFor(() => expect(h.walls).toHaveLength(1));

		fireEvent.keyDown(h.canvas, { key: "z", metaKey: true });
		await waitFor(() => expect(h.walls).toHaveLength(0));

		fireEvent.keyDown(h.canvas, { key: "y", metaKey: true });
		await waitFor(() => expect(h.walls).toHaveLength(1));

		const input = document.createElement("input");
		document.body.appendChild(input);
		input.focus();
		fireEvent.keyDown(input, { key: "z", ctrlKey: true });
		await Promise.resolve();
		expect(h.walls).toHaveLength(1);
	});

	test("avoids tool drafts and reports conflicting snapshot failures", async () => {
		const h = harness();
		const errorSpy = spyOn(toast, "error").mockImplementation(() => "toast");
		const view = render(<MapToolbar session={h.session} variant="rail" />);
		await act(async () => {
			await h.store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
			await h.store.update("walls", [{ id: h.walls[0]!.id, c: [0, 0, 20, 0] }]);
		});
		h.canvas.focus();

		h.sceneTools.drawing.setPendingVertices(2);
		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await Promise.resolve();
		expect(h.walls[0]?.c).toEqual([0, 0, 20, 0]);
		h.sceneTools.drawing.setPendingVertices(0);

		mapEditing(h.engine as never).set({ start: { x: 1, y: 1 } });
		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await Promise.resolve();
		expect(h.walls[0]?.c).toEqual([0, 0, 20, 0]);
		mapEditing(h.engine as never).set({ start: null });

		Object.assign(h.engine, { isPointerBusy: () => true });
		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await Promise.resolve();
		expect(h.walls[0]?.c).toEqual([0, 0, 20, 0]);
		Object.assign(h.engine, { isPointerBusy: () => false });

		const id = h.walls[0]!.id;
		h.mutateWall(id, { c: [0, 0, 88, 0] });
		fireEvent.click(view.getByRole("button", { name: "撤销" }));
		await waitFor(() => {
			expect(errorSpy).toHaveBeenCalledWith(
				"地图已有新改动，无法撤销或重做这一步",
			);
		});
		expect(h.walls[0]?.c).toEqual([0, 0, 88, 0]);
		expect(
			view.getByRole("button", { name: "撤销" }).hasAttribute("disabled"),
		).toBe(false);
		errorSpy.mockRestore();
	});

	test("reports command failures and keeps history retryable", async () => {
		const h = harness();
		const errorSpy = spyOn(toast, "error").mockImplementation(() => "toast");
		const view = render(<MapToolbar session={h.session} variant="rail" />);
		await act(async () => {
			await h.store.create("walls", [{ levelId: null, c: [0, 0, 10, 0] }]);
			await h.store.update("walls", [{ id: h.walls[0]!.id, c: [0, 0, 20, 0] }]);
		});
		h.canvas.focus();
		h.setFailNextUpdate(new Error("network down"));
		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await waitFor(() => {
			expect(errorSpy).toHaveBeenCalledWith("撤销或重做失败");
		});
		expect(
			view.getByRole("button", { name: "撤销" }).hasAttribute("disabled"),
		).toBe(false);
		expect(h.walls[0]?.c).toEqual([0, 0, 20, 0]);
		errorSpy.mockClear();
		fireEvent.keyDown(h.canvas, { key: "z", ctrlKey: true });
		await waitFor(() => expect(h.walls[0]?.c).toEqual([0, 0, 10, 0]));
		expect(errorSpy).not.toHaveBeenCalled();
		errorSpy.mockRestore();
	});

	test("drawer moves undo/redo into the More tools edit group", async () => {
		const h = harness();
		const view = render(<MapToolbar session={h.session} variant="drawer" />);
		expect(view.queryByRole("button", { name: "撤销" })).toBeNull();
		expect(view.queryByRole("button", { name: "重做" })).toBeNull();
		fireEvent.click(view.getByRole("button", { name: "更多工具" }));
		const editGroup = view.getByRole("group", { name: "场景编辑" });
		const undo = within(editGroup).getByRole("button", { name: "撤销" });
		const redo = within(editGroup).getByRole("button", { name: "重做" });
		expect(undo.hasAttribute("disabled")).toBe(true);
		expect(redo.hasAttribute("disabled")).toBe(true);
		expect(undo.getAttribute("title")).toBe(
			"撤销上一步地图编辑（Ctrl/Cmd+Z）",
		);
		await act(async () => {
			await h.store.create("walls", [
				{ levelId: null, c: [0, 0, 10, 0] },
			]);
		});
		await waitFor(() => {
			expect(undo.hasAttribute("disabled")).toBe(false);
		});
		fireEvent.click(undo);
		await waitFor(() => expect(h.walls).toHaveLength(0));
	});

	test("does not expose history controls to players or preview hosts", () => {
		for (const options of [
			{ actor: PLAYER },
			{ hostKind: "preview" as const },
		]) {
			const h = harness(options);
			const view = render(<MapToolbar session={h.session} variant="rail" />);
			expect(view.queryByRole("button", { name: "撤销" })).toBeNull();
			fireEvent.click(view.getByRole("button", { name: "更多工具" }));
			expect(view.queryByRole("button", { name: "撤销" })).toBeNull();
			view.unmount();
		}
	});
});
