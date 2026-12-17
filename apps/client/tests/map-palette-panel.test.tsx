import { afterEach, describe, expect, mock, test } from "bun:test";
import {
	AmbientSoundData,
	defaultMapConfig,
	LightData,
	MAX_SCENE_DOCS_PER_COMMAND,
	RegionData,
	TileData,
	TokenData,
	WallData,
	type MapConfig,
	type SceneActor,
	type SceneDoc,
	type SceneDocCollection,
} from "@cogm/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
	within,
	type RenderResult,
} from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapLayerId } from "../src/features/map/engine/layers";
import type { MapSession } from "../src/features/map/map-session";
import {
	createScenePermissions,
	type SceneDocStore,
	type SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";
import { PlaceableDirectory } from "../src/features/map/toolbar/placeable-panel";

afterEach(cleanup);

const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
const metadata = { sort: 0, hidden: false, createdBy: null, levelId: null };

function light(
	id: string,
	data: Partial<SceneDoc<"lights">> = {},
): SceneDoc<"lights"> {
	return {
		...LightData.parse({ x: 10, y: 20, bright: 10, dim: 20 }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"lights">;
}

function wall(
	id: string,
	data: Partial<SceneDoc<"walls">> = {},
): SceneDoc<"walls"> {
	return {
		...WallData.parse({ c: [0, 0, 100, 0], door: "door", ds: "locked" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"walls">;
}

function sound(
	id: string,
	data: Partial<SceneDoc<"ambientSounds">> = {},
): SceneDoc<"ambientSounds"> {
	return {
		...AmbientSoundData.parse({ x: 0, y: 0, radius: 30, assetId: "assets/rain.ogg" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"ambientSounds">;
}

function tile(
	id: string,
	data: Partial<SceneDoc<"tiles">> = {},
): SceneDoc<"tiles"> {
	return {
		...TileData.parse({ x: 0, y: 0, width: 100, height: 100, img: "assets/rock.png" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"tiles">;
}

function region(
	id: string,
	data: Partial<SceneDoc<"regions">> = {},
): SceneDoc<"regions"> {
	return {
		...RegionData.parse({ shapes: [{ type: "rect", x: 0, y: 0, width: 100, height: 100 }] }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"regions">;
}

function token(
	id: string,
	data: Partial<SceneDoc<"tokens">> = {},
): SceneDoc<"tokens"> {
	return {
		...TokenData.parse({ x: 10, y: 10, name: "英雄" }),
		...metadata,
		id,
		...data,
	} as SceneDoc<"tokens">;
}

function fakeSession(options: {
	docs?: Partial<Record<SceneDocCollection, readonly SceneDoc[]>>;
	config?: MapConfig;
	actor?: SceneActor;
} = {}) {
	const config = options.config ?? defaultMapConfig();
	let docs: Record<string, readonly SceneDoc[]> = {};
	for (const [collection, items] of Object.entries(options.docs ?? {})) {
		docs[collection] = items ?? [];
	}
	let permissions = createScenePermissions(options.actor ?? GM, {
		allowPlayerDrawings: true,
	});
	let levelId: string | null = null;
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const events = new TypedEmitter<{ layers: { hidden: readonly MapLayerId[] } }>();
	const update = mock(
		async (_collection: SceneDocCollection, _patches: readonly unknown[]) => undefined,
	);
	const setLevelId = mock((id: string | null) => {
		levelId = id;
	});
	const store = {
		kind: "session" as const,
		get permissions() {
			return permissions;
		},
		getMapConfig: () => config,
		getLevelId: () => levelId,
		setLevelId,
		getDocs: ((collection: SceneDocCollection) => docs[collection] ?? []) as SceneDocStore["getDocs"],
		getDocsAcrossLevels: ((collection: SceneDocCollection) =>
			docs[collection] ?? []) as SceneDocStore["getDocs"],
		getDoc: (collection: SceneDocCollection, id: string) =>
			(docs[collection] ?? []).find((doc) => doc.id === id),
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		update,
		dispose: () => undefined,
	};
	const engine = {
		events,
		config,
		isDestroyed: false,
		getHiddenLayers: () => [] as MapLayerId[],
		getView: () => ({ center: { x: 0, y: 0 }, scale: 1 }),
		canvasBounds: { x: 0, y: 0, width: 1000, height: 800 },
		canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 }) },
		focusOn: mock(() => undefined),
		setSelection: mock(() => undefined),
		getSelection: () => [] as string[],
	};
	const session = {
		engine,
		store,
		selectSettings: { boxMode: false, subscribe: () => () => undefined, setBoxMode: () => undefined },
		measure: {},
		sceneTools: {},
		host: { kind: "session", getRuleId: () => null },
	} as unknown as MapSession;
	return {
		session,
		store,
		update,
		setLevelId,
		setDocs: (next: Partial<Record<SceneDocCollection, readonly SceneDoc[]>>) => {
			docs = {};
			for (const [collection, items] of Object.entries(next)) {
				docs[collection] = items ?? [];
			}
		},
		notify: (change: SceneDocStoreChange) => {
			act(() => {
				for (const listener of [...listeners]) listener(change);
			});
		},
		setActor: (actor: SceneActor) => {
			permissions = createScenePermissions(actor, { allowPlayerDrawings: true });
		},
	};
}

async function chooseOption(view: RenderResult, label: string, option: string) {
	fireEvent.keyDown(view.getByRole("combobox", { name: label }), { key: "Enter" });
	fireEvent.click(
		await within(view.baseElement).findByRole("option", { name: option }),
	);
}

function openPalette(view: RenderResult) {
	const tab = view.getByRole("tab", { name: "批量编辑" });
	fireEvent.mouseDown(tab, { button: 0 });
	fireEvent.click(tab);
}

function enabledField(view: RenderResult, field: string) {
	fireEvent.click(view.getByRole("checkbox", { name: `启用 ${field}` }));
}

describe("palette panel selection and visibility", () => {
	test("selects all filtered objects, shows mixed-kind guidance and batches hide/show per kind", async () => {
		const h = fakeSession({
			docs: {
				lights: [
					light("l1", { hidden: true }),
					light("l2", { hidden: false }),
				],
				walls: [wall("w1", { hidden: false })],
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		const list = view.getByRole("list", { name: "可批量编辑的对象列表" });
		expect(list.className).toContain("overflow-y-auto");
		expect(list.className).toContain("min-w-0");
		expect(view.getByText("已选 0 个对象")).toBeTruthy();
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		expect(view.getByText("已选 3 个对象")).toBeTruthy();
		expect(view.getByText("所选对象种类不同，仅可批量隐藏或显示。")).toBeTruthy();
		expect(view.getByText("将隐藏 2 个，将显示 1 个")).toBeTruthy();
		expect(view.getByRole("button", { name: "隐藏所选（2）" })).toBeTruthy();
		expect(view.getByRole("button", { name: "显示所选（1）" })).toBeTruthy();

		fireEvent.click(view.getByRole("button", { name: "隐藏所选（2）" }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(2));
		expect(h.update.mock.calls).toEqual([
			["lights", [{ id: "l2", hidden: true }]],
			["walls", [{ id: "w1", hidden: true }]],
		]);
		await waitFor(() => expect(view.getByText("已更新 2 个对象")).toBeTruthy());

		h.update.mockClear();
		fireEvent.click(view.getByRole("button", { name: "显示所选（1）" }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
		expect(h.update.mock.calls).toEqual([
			["lights", [{ id: "l1", hidden: false }]],
		]);
	});

	test("shows unsupported guidance for tokens and clears selection when the floor changes", async () => {
		const config = defaultMapConfig({
			levels: [{ id: "upper", name: "二楼", bottom: 10, top: 20 }],
		});
		const h = fakeSession({
			docs: {
				tokens: [token("t1", { name: "英雄" })],
				lights: [
					light("ground", { x: 10, y: 20, levelId: null }),
					light("upper", { x: 30, y: 40, levelId: "upper" }),
				],
			},
			config,
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		await chooseOption(view, "对象种类", "棋子");
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "选择 英雄" }));
		expect(view.getByText("该类对象仅支持批量隐藏或显示。")).toBeTruthy();
		expect(view.queryByRole("checkbox", { name: "启用 亮光半径" })).toBeNull();
		fireEvent.click(view.getByRole("button", { name: "清空选择" }));
		expect(view.getByText("已选 0 个对象")).toBeTruthy();

		await chooseOption(view, "对象种类", "光源");
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		expect(view.getByText("已选 1 个对象")).toBeTruthy();
		await chooseOption(view, "楼层", "二楼");
		expect(view.getByText("已选 0 个对象")).toBeTruthy();
		expect(view.getByRole("checkbox", { name: "选择 光源" })).toBeTruthy();
		expect(h.update).not.toHaveBeenCalled();
	});

	test("drops deleted objects from selection and prevents applying stale items", async () => {
		const h = fakeSession({ docs: { lights: [light("l1")] } });
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "选择 光源" }));
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		h.setDocs({ lights: [] });
		h.notify({ type: "docs", collection: "lights", added: [], updated: [], removedIds: ["l1"] });
		expect(view.getByText("没有可选择的对象")).toBeTruthy();
		expect(view.queryByRole("button", { name: "应用修改" })).toBeNull();
		expect(h.update).not.toHaveBeenCalled();
	});
});

describe("palette panel property editing", () => {
	test("previews impact, applies only checked fields and can cancel", async () => {
		const h = fakeSession({
			docs: {
				lights: [
					light("l1", { hidden: true }),
					light("l2", { hidden: false }),
				],
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		expect(view.getByText("已选 2 个对象")).toBeTruthy();
		expect(view.getByText("请至少勾选一个要修改的字段")).toBeTruthy();

		enabledField(view, "亮光半径");
		const input = view.getByRole("spinbutton", { name: "亮光半径的值" });
		expect(input.hasAttribute("disabled")).toBe(false);
		fireEvent.input(input, { target: { value: "-5" } });
		expect(view.getByText("超出允许范围")).toBeTruthy();
		expect(view.getByRole("button", { name: "应用修改" }).hasAttribute("disabled")).toBe(true);

		fireEvent.input(input, { target: { value: "30" } });
		expect(view.queryByText("超出允许范围")).toBeNull();
		expect(view.getByText("将修改 2 个对象（共选中 2 个）")).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "取消编辑" }));
		expect(view.getByRole("checkbox", { name: "启用 亮光半径" }).getAttribute("aria-checked")).toBe(
			"false",
		);
		expect(input.hasAttribute("disabled")).toBe(true);
		expect(view.getByText("请至少勾选一个要修改的字段")).toBeTruthy();
		expect(h.update).not.toHaveBeenCalled();

		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		fireEvent.click(view.getByRole("button", { name: "应用修改" }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
		expect(h.update).toHaveBeenCalledWith("lights", [
			{ id: "l1", bright: 30 },
			{ id: "l2", bright: 30 },
		]);
		await waitFor(() => expect(view.getByText("已更新 2 个对象")).toBeTruthy());
	});

	test("shows kind-specific fields for every supported palette kind", async () => {
		const h = fakeSession({
			docs: {
				lights: [light("l1")],
				walls: [wall("w1")],
				ambientSounds: [sound("s1")],
				tiles: [tile("t1")],
				regions: [region("r1")],
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		const cases = [
			["光源", "亮光半径", "门类型"],
			["墙", "门类型", "亮光半径"],
			["环境音", "音量", "门类型"],
			["贴图", "所在层", "音量"],
			["区域", "高度下限", "亮光半径"],
		] as const;
		for (const [kindLabel, expected, absent] of cases) {
			await chooseOption(view, "对象种类", kindLabel);
			fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
			expect(view.getByRole("checkbox", { name: `启用 ${expected}` })).toBeTruthy();
			expect(view.queryByRole("checkbox", { name: `启用 ${absent}` })).toBeNull();
			expect(view.getByRole("region", { name: "批量属性" }).className).toContain(
				"min-w-0",
			);
			fireEvent.click(view.getByRole("button", { name: "清空选择" }));
		}
	});

	test("re-reads the latest documents before applying and skips already-updated ones", async () => {
		const h = fakeSession({
			docs: { lights: [light("l1", { bright: 10 }), light("l2", { bright: 10 })] },
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		expect(view.getByText("将修改 2 个对象（共选中 2 个）")).toBeTruthy();
		h.setDocs({
			lights: [light("l1", { bright: 30 }), light("l2", { bright: 10 })],
		});
		fireEvent.click(view.getByRole("button", { name: "应用修改" }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
		expect(h.update).toHaveBeenCalledWith("lights", [{ id: "l2", bright: 30 }]);
		await waitFor(() => expect(view.getByText("已更新 1 个对象")).toBeTruthy());
	});

	test("aborts when permissions are lost or documents disappear before apply", async () => {
		const h = fakeSession({ docs: { lights: [light("l1"), light("l2")] } });
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		h.setDocs({ lights: [light("l1")] });
		fireEvent.click(view.getByRole("button", { name: "应用修改" }));
		await waitFor(() => expect(view.getByText("部分所选对象已不存在，未修改任何对象")).toBeTruthy());
		expect(h.update).not.toHaveBeenCalled();

		view.unmount();
		const lost = fakeSession({ docs: { lights: [light("l1")] } });
		const lostView = render(<PlaceableDirectory session={lost.session} />);
		openPalette(lostView);
		fireEvent.click(lostView.getByRole("checkbox", { name: "全选当前结果" }));
		enabledField(lostView, "亮光半径");
		fireEvent.input(lostView.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		lost.setActor(PLAYER);
		fireEvent.click(lostView.getByRole("button", { name: "应用修改" }));
		expect(lost.update).not.toHaveBeenCalled();
	});

	test("reports store update failures without clearing the edit", async () => {
		const h = fakeSession({ docs: { lights: [light("l1")] } });
		h.update.mockImplementationOnce(async () => {
			throw new Error("denied");
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "选择 光源" }));
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		fireEvent.click(view.getByRole("button", { name: "应用修改" }));
		await waitFor(() => expect(view.getByText("无法提交批量修改")).toBeTruthy());
		expect(view.getByRole("checkbox", { name: "启用 亮光半径" }).getAttribute("aria-checked")).toBe(
			"true",
		);
		expect(view.getByRole("spinbutton", { name: "亮光半径的值" })).toBeTruthy();
	});
});

describe("palette batch command limits", () => {
	test("submits 200 patches in one command for visibility and properties", async () => {
		const limit = MAX_SCENE_DOCS_PER_COMMAND;
		const h = fakeSession({
			docs: {
				lights: Array.from({ length: limit }, (_, index) =>
					light(`l${index}`, { bright: 10 }),
				),
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		expect(view.getByText(`已选 ${limit} 个对象`)).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: `隐藏所选（${limit}）` }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
		const hideCall = h.update.mock.calls[0] as [
			string,
			Array<{ id: string; hidden?: boolean }>,
		];
		expect(hideCall[0]).toBe("lights");
		expect(hideCall[1]).toHaveLength(limit);
		expect(hideCall[1][0]).toEqual({ id: "l0", hidden: true });
		expect(hideCall[1][limit - 1]).toEqual({
			id: `l${limit - 1}`,
			hidden: true,
		});
		await waitFor(() =>
			expect(view.getByText(`已更新 ${limit} 个对象`)).toBeTruthy(),
		);

		h.update.mockClear();
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		expect(
			view.getByText(`将修改 ${limit} 个对象（共选中 ${limit} 个）`),
		).toBeTruthy();
		fireEvent.click(view.getByRole("button", { name: "应用修改" }));
		await waitFor(() => expect(h.update).toHaveBeenCalledTimes(1));
		const propertyCall = h.update.mock.calls[0] as [
			string,
			Array<{ id: string; bright?: number }>,
		];
		expect(propertyCall[0]).toBe("lights");
		expect(propertyCall[1]).toHaveLength(limit);
		expect(propertyCall[1][0]).toEqual({ id: "l0", bright: 30 });
		expect(propertyCall[1][limit - 1]).toEqual({
			id: `l${limit - 1}`,
			bright: 30,
		});
	});

	test("blocks 201 changed property patches with a Chinese limit message", () => {
		const limit = MAX_SCENE_DOCS_PER_COMMAND;
		const h = fakeSession({
			docs: {
				lights: Array.from({ length: limit + 1 }, (_, index) =>
					light(`l${index}`, { bright: 10 }),
				),
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		enabledField(view, "亮光半径");
		fireEvent.input(view.getByRole("spinbutton", { name: "亮光半径的值" }), {
			target: { value: "30" },
		});
		const propertySection = view.getByRole("region", { name: "批量属性" });
		expect(
			within(propertySection).getByText(
				`单组最多修改 ${limit} 个对象（当前 ${limit + 1} 个），请缩小筛选范围或减少选择。`,
			),
		).toBeTruthy();
		const apply = within(propertySection).getByRole("button", {
			name: "应用修改",
		});
		expect(apply.hasAttribute("disabled")).toBe(true);
		fireEvent.click(apply);
		expect(h.update).not.toHaveBeenCalled();
	});

	test("validates every visibility group before writing to avoid partial success", () => {
		const limit = MAX_SCENE_DOCS_PER_COMMAND;
		const h = fakeSession({
			docs: {
				lights: [light("small", { bright: 10, hidden: false })],
				walls: Array.from({ length: limit + 1 }, (_, index) =>
					wall(`w${index}`, { hidden: false }),
				),
			},
		});
		const view = render(<PlaceableDirectory session={h.session} />);
		openPalette(view);
		fireEvent.click(view.getByRole("checkbox", { name: "全选当前结果" }));
		expect(view.getByText(`已选 ${limit + 2} 个对象`)).toBeTruthy();
		const visibilitySection = view.getByRole("region", {
			name: "批量显示与隐藏",
		});
		expect(
			within(visibilitySection).getByText(
				`单组最多修改 ${limit} 个对象（当前 ${limit + 1} 个），请缩小筛选范围或减少选择。`,
			),
		).toBeTruthy();
		const hide = within(visibilitySection).getByRole("button", {
			name: `隐藏所选（${limit + 2}）`,
		});
		expect(hide.hasAttribute("disabled")).toBe(true);
		fireEvent.click(hide);
		expect(h.update).not.toHaveBeenCalled();
	});
});
