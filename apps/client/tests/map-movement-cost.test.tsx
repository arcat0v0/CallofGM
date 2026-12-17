import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import {
	coc7e,
	defaultMapConfig,
	RegionDoc,
	TokenData,
	type MapPoint,
	type SceneActor,
	type SceneDoc,
	type WallData,
} from "@cogm/shared";
import type { MapViewInfo } from "../src/features/map/engine/layers";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapPointerEvent } from "../src/features/map/engine/tools";
import { TokenHud } from "../src/features/map/hud/token-hud";
import type { MapSession } from "../src/features/map/map-session";
import { getTokenDragRuler } from "../src/features/map/measure/drag-ruler";
import { createMeasureContext } from "../src/features/map/measure/measure-context";
import {
	dragTotalLabelText,
	rulerLabels,
} from "../src/features/map/measure/ruler-labels";
import { RegionPanel } from "../src/features/map/regions/region-panel";
import { regionSettings } from "../src/features/map/regions/region-tool";
import {
	createScenePermissions,
	type SceneDocPatch,
} from "../src/features/map/store/scene-doc-store";
import {
	SelectTool,
	type SelectToolEngine,
	SelectToolSettings,
	type SelectToolStore,
} from "../src/features/map/tokens/select-tool";
import type { TokenDoc } from "../src/features/map/tokens/token-geometry";
import { TokenInteraction } from "../src/features/map/tokens/token-interaction";

afterEach(cleanup);

function makeToken(
	id: string,
	patch: Partial<TokenDoc> = {},
): TokenDoc {
	return {
		id,
		sort: 0,
		hidden: false,
		createdBy: "gm-1",
		...TokenData.parse({ x: 800, y: 600, name: "侦察员" }),
		...patch,
	};
}

describe("drag ruler movement cost labels (walk vs fly, custom terrain)", () => {
	test("live-playtest 4m path: walk=7m (with geometric 4m), fly=4m, ordinary ruler stays geometric 4m", () => {
		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 1,
				units: "m",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
			measurement: { diagonals: "equidistant" },
		});
		const region = RegionDoc.parse({
			id: "mud",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 2,
					modeMultipliers: { walk: 2, fly: 1 },
				},
			],
		});
		const ctx = createMeasureContext(config, coc7e.coc7eMeasurementPolicy, [region]);
		const walkPath = [
			{ x: 850, y: 650 },
			{ x: 450, y: 650 },
		];
		const flyPath = [
			{ x: 450, y: 650 },
			{ x: 850, y: 650 },
		];

		// Ordinary ruler: pure geometric
		const ordinary = rulerLabels(ctx, walkPath, "distance");
		expect(ordinary.total?.text).toBe("4 m");

		// Walking drag ruler: 7m cost, 4m geometric
		const walk = rulerLabels(ctx, walkPath, "movement", 0, "walk");
		expect(walk.total?.text).toBe("7 m");
		expect(walk.total?.geometricText).toBe("4 m");
		expect(dragTotalLabelText(walk.total!, false)).toBe("7 m · 距离 4 m");

		// Flying drag ruler: 4m cost, 4m geometric
		const fly = rulerLabels(ctx, flyPath, "movement", 0, "fly");
		expect(fly.total?.text).toBe("4 m");
		expect(fly.total?.geometricText).toBe("4 m");
		expect(dragTotalLabelText(fly.total!, false)).toBe("飞行 4 m");

		// Custom terrain: walk 1x, fly 3x
		const storm = RegionDoc.parse({
			id: "storm",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [
				{
					type: "difficultTerrain",
					multiplier: 1,
					modeMultipliers: { walk: 1, fly: 3 },
				},
			],
		});
		const stormCtx = createMeasureContext(config, coc7e.coc7eMeasurementPolicy, [storm]);
		const stormFly = rulerLabels(stormCtx, walkPath, "movement", 0, "fly");
		expect(stormFly.total?.text).toBe("10 m");
		expect(dragTotalLabelText(stormFly.total!, false)).toBe("飞行 10 m · 距离 4 m");
	});
});

describe("SelectTool publishes movementMode to drag ruler and still blocks walls when flying", () => {
	function pointer(x: number, y: number): MapPointerEvent {
		return {
			world: { x, y },
			screen: { x, y },
			button: 0,
			buttons: 1,
			pointerId: 1,
			pointerType: "mouse",
			isPrimary: true,
			shiftKey: false,
			ctrlKey: false,
			altKey: false,
			metaKey: false,
			original: undefined as unknown as MapPointerEvent["original"],
		};
	}

	test("flying token publishes movementMode='fly' on drag ruler and cannot phase through walls", () => {
		const pc: SceneActor = {
			isGm: false,
			userId: "u-1",
			seatRole: "pc",
			characterId: "c-1",
		};
		const token = makeToken("t1", {
			x: 100,
			y: 100,
			movementMode: "fly",
			characterId: "c-1",
			ownerUserIds: ["u-1"],
		});
		const wall: SceneDoc<"walls"> = {
			id: "w1",
			sort: 0,
			hidden: false,
			createdBy: "gm-1",
			levelId: null,
			c: [300, 0, 300, 400],
			move: "normal",
			sight: "normal",
			light: "normal",
			sound: "normal",
			direction: "both",
			door: "none",
			ds: "closed",
			threshold: 0,
		} satisfies SceneDoc<"walls"> & WallData;

		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 1,
				units: "m",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
			canvas: { width: 1000, height: 800 },
		});
		const updateSpy = mock(async (_c: "tokens", _p: SceneDocPatch<"tokens">[]) => {});
		const wrappedStore = {
			permissions: createScenePermissions(pc, { allowPlayerDrawings: true }),
			getLevelId: () => null,
			getDocs: (collection: string) =>
				collection === "tokens"
					? [token]
					: collection === "walls"
						? [wall]
						: [],
			update: updateSpy,
			subscribe: () => () => {},
		} as unknown as SelectToolStore;
		const events = new TypedEmitter();
		const errors: unknown[] = [];
		let selection: string[] = ["t1"];
		const engine = {
			config,
			events,
			canvasBounds: { x: 0, y: 0, width: 1000, height: 800 },
			getHiddenLayers: () => [],
			getVisibleVision: () => null,
			isTokenConcealed: () => false,
			canSeeWorld: () => true,
			getHover: () => null,
			setHover: () => {},
			getSelection: () => selection,
			setSelection: (ids: string[]) => {
				selection = ids;
			},
			getTargets: () => [],
			setTargets: () => {},
			toggleTarget: () => {},
			reportCommandError: (err: unknown) => errors.push(err),
		} as unknown as SelectToolEngine;
		const settings = new SelectToolSettings();
		const tool = new SelectTool({
			engine,
			store: wrappedStore,
			interaction: new TokenInteraction(),
			overlay: { show: () => {} },
			settings,
		});

		// Drag flying token across the wall at x = 300
		tool.onPointerDown(pointer(150, 150));
		tool.onPointerMove(pointer(450, 150));
		const ruler = getTokenDragRuler(engine);
		expect(ruler?.movementMode).toBe("fly");
		expect(ruler?.blockedSegments?.length).toBeGreaterThan(0);

		tool.onPointerUp(pointer(450, 150));
		expect(updateSpy).not.toHaveBeenCalled();
		expect(errors).toHaveLength(1);
	});
});

describe("TokenHud movementMode control and permission boundaries", () => {
	function makeHudSession(actor: SceneActor, tokens: TokenDoc[]) {
		const update = mock(async (_c: string, _patches: unknown[]) => {});
		const permissions = createScenePermissions(actor, {
			allowPlayerDrawings: true,
		});
		const config = defaultMapConfig({
			grid: {
				type: "square",
				size: 100,
				distance: 1,
				units: "m",
				color: "#000000",
				alpha: 0.4,
				offsetX: 0,
				offsetY: 0,
			},
		});
		const session = {
			host: {
				kind: "session",
				getRuleId: () => "coc7e",
				characters: { get: () => [], subscribe: () => () => {} },
			},
			engine: {
				config,
				isDestroyed: false,
				events: new TypedEmitter(),
				getTargets: () => [],
				setTargets: () => {},
				setSelection: () => {},
				reportCommandError: () => {},
			},
			store: {
				permissions,
				getMapConfig: () => config,
				getDocs: (collection: string) => (collection === "tokens" ? tokens : []),
				update,
			},
		} as unknown as MapSession;
		return { session, update };
	}

	const view = {
		view: { center: { x: 600, y: 400 }, scale: 1 },
		screen: { width: 1200, height: 800 },
		visible: { x: 0, y: 0, width: 1200, height: 800 },
		resolution: 1,
		quality: "high",
	} as unknown as MapViewInfo;

	test("owning PC can toggle movementMode from compact HUD and expanded properties", () => {
		const pc: SceneActor = {
			isGm: false,
			userId: "u-1",
			seatRole: "pc",
			characterId: "c-1",
		};
		const token = makeToken("t1", {
			characterId: "c-1",
			ownerUserIds: ["u-1"],
			movementMode: "walk",
		});
		const { session, update } = makeHudSession(pc, [token]);

		const rendered = render(
			<TokenHud
				session={session}
				tokens={[token]}
				view={view}
				targets={[]}
				expanded={false}
				onExpandedChange={() => {}}
				onOpenSheet={() => {}}
				onEditState={() => {}}
				onEditSenses={() => {}}
				onDelete={() => {}}
				onClose={() => {}}
			/>,
		);
		const toggle = rendered.getByRole("button", { name: "切换为飞行" });
		fireEvent.click(toggle);
		expect(update).toHaveBeenCalledWith("tokens", [{ id: "t1", movementMode: "fly" }]);

		rendered.rerender(
			<TokenHud
				session={session}
				tokens={[{ ...token, movementMode: "fly" }]}
				view={view}
				targets={[]}
				expanded
				onExpandedChange={() => {}}
				onOpenSheet={() => {}}
				onEditState={() => {}}
				onEditSenses={() => {}}
				onDelete={() => {}}
				onClose={() => {}}
			/>,
		);
		const walkRadio = rendered.getByRole("radio", { name: "步行" });
		fireEvent.click(walkRadio);
		expect(update).toHaveBeenLastCalledWith("tokens", [
			{ id: "t1", movementMode: "walk" },
		]);
	});

	test("non-owner PC and OB cannot edit movementMode", () => {
		const pc2: SceneActor = {
			isGm: false,
			userId: "u-2",
			seatRole: "pc",
			characterId: "c-2",
		};
		const token = makeToken("t1", {
			characterId: "c-1",
			ownerUserIds: ["u-1"],
			movementMode: "fly",
		});
		const { session } = makeHudSession(pc2, [token]);

		const rendered = render(
			<TokenHud
				session={session}
				tokens={[token]}
				view={view}
				targets={[]}
				expanded={false}
				onExpandedChange={() => {}}
				onOpenSheet={() => {}}
				onEditState={() => {}}
				onEditSenses={() => {}}
				onDelete={() => {}}
				onClose={() => {}}
			/>,
		);
		expect(rendered.queryByRole("button", { name: "切换为步行" })).toBeNull();
		expect(rendered.queryByRole("button", { name: "切换为飞行" })).toBeNull();

		rendered.rerender(
			<TokenHud
				session={session}
				tokens={[token]}
				view={view}
				targets={[]}
				expanded
				onExpandedChange={() => {}}
				onOpenSheet={() => {}}
				onEditState={() => {}}
				onEditSenses={() => {}}
				onDelete={() => {}}
				onClose={() => {}}
			/>,
		);
		const walkRadio = rendered.getByRole("radio", { name: "步行" }) as HTMLButtonElement;
		expect(walkRadio.disabled).toBe(true);
	});
});

describe("RegionPanel GM difficult terrain per-mode configuration", () => {
	test("GM configures fly-bypass toggle and custom walk/fly multipliers, compatible with legacy regions", () => {
		const gm: SceneActor = {
			isGm: true,
			userId: "gm-1",
			seatRole: null,
			characterId: null,
		};
		const legacyRegion = RegionDoc.parse({
			id: "r1",
			shapes: [{ type: "rect", x: 400, y: 600, width: 300, height: 100 }],
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		});
		const config = defaultMapConfig();
		const update = mock(async (_c: string, _patches: unknown[]) => {});
		const engine = { config, events: new TypedEmitter() } as unknown as MapSession["engine"];
		const session = {
			host: { kind: "session", getRuleId: () => "coc7e" },
			engine,
			store: {
				permissions: createScenePermissions(gm, { allowPlayerDrawings: true }),
				getMapConfig: () => config,
				getDoc: (_c: string, id: string) => (id === "r1" ? legacyRegion : undefined),
				getDocs: () => [legacyRegion],
				subscribe: () => () => {},
				update,
				remove: mock(async () => {}),
			},
		} as unknown as MapSession;
		regionSettings(engine).set({ mode: "select", selected: "r1" });

		const rendered = render(<RegionPanel session={session} />);
		// Legacy region loads with walk=2, fly=2, fly bypass OFF
		const walkInput = rendered.getByLabelText("步行倍率") as HTMLInputElement;
		const flyInput = rendered.getByLabelText("飞行倍率") as HTMLInputElement;
		const bypassSwitch = rendered.getByRole("switch", { name: "飞行绕过地面困难" });
		expect(walkInput.value).toBe("2");
		expect(flyInput.value).toBe("2");
		expect(bypassSwitch.getAttribute("aria-checked")).toBe("false");

		// Turn ON fly bypass -> fly becomes 1
		fireEvent.click(bypassSwitch);
		expect(flyInput.value).toBe("1");
		expect(bypassSwitch.getAttribute("aria-checked")).toBe("true");

		// Submit saves { walk: 2, fly: 1 }
		fireEvent.click(rendered.getByRole("button", { name: "保存区域" }));
		expect(update).toHaveBeenCalledTimes(1);
		const savedPatch = (update.mock.calls[0]?.[1] as Array<Record<string, unknown>>)[0];
		expect(savedPatch?.behaviors).toEqual([
			{
				type: "difficultTerrain",
				multiplier: 2,
				modeMultipliers: { walk: 2, fly: 1 },
			},
		]);

		// Turn OFF fly bypass -> fly defaults to >= 2, then customize fly multiplier to 3 and save { walk: 2, fly: 3 }
		fireEvent.click(bypassSwitch);
		expect(bypassSwitch.getAttribute("aria-checked")).toBe("false");
		expect(flyInput.value).toBe("2");
		fireEvent.focusIn(flyInput);
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
			flyInput,
			"3",
		);
		fireEvent.input(flyInput);
		fireEvent.keyUp(flyInput);
		expect(flyInput.value).toBe("3");
		fireEvent.click(rendered.getByRole("button", { name: "保存区域" }));
		const customPatch = (update.mock.calls[1]?.[1] as Array<Record<string, unknown>>)[0];
		expect(customPatch?.behaviors).toEqual([
			{
				type: "difficultTerrain",
				multiplier: 2,
				modeMultipliers: { walk: 2, fly: 3 },
			},
		]);
	});
});
