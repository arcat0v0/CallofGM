import { describe, expect, test } from "bun:test";
import {
	DisposableBag,
	TypedEmitter,
} from "../src/features/map/engine/emitter";
import {
	compareLayerIds,
	LayerRendererRegistry,
	layerIndex,
	MAP_LAYER_ORDER,
	type MapLayerRendererRegistration,
} from "../src/features/map/engine/layers";
import {
	MAP_TOOL_MODES,
	type MapTool,
	type MapToolContext,
	ToolRegistry,
	ToolSwitcher,
} from "../src/features/map/engine/tools";

function renderer(
	id: string,
	layer: MapLayerRendererRegistration["layer"],
): MapLayerRendererRegistration {
	return {
		id,
		layer,
		create: () => ({ mount: () => undefined, destroy: () => undefined }),
	};
}

describe("map layer stack", () => {
	test("layers are ordered background to controls exactly as designed", () => {
		expect([...MAP_LAYER_ORDER]).toEqual([
			"background",
			"grid",
			"tilesBelow",
			"drawings",
			"templates",
			"tokens",
			"tilesOverhead",
			"lighting",
			"weather",
			"vision",
			"fog",
			"notes",
			"controls",
		]);
	});

	test("layerIndex and compareLayerIds follow the stack", () => {
		expect(layerIndex("background")).toBe(0);
		expect(layerIndex("controls")).toBe(MAP_LAYER_ORDER.length - 1);
		expect(compareLayerIds("grid", "tokens")).toBeLessThan(0);
		expect(compareLayerIds("fog", "tilesOverhead")).toBeGreaterThan(0);
		expect(compareLayerIds("notes", "notes")).toBe(0);
	});

	test("renderer registry sorts by layer, then by registration order", () => {
		const registry = new LayerRendererRegistry();
		registry.register(renderer("tokens-a", "tokens"));
		registry.register(renderer("grid", "grid"));
		registry.register(renderer("fog", "fog"));
		registry.register(renderer("tokens-b", "tokens"));
		registry.register(renderer("background", "background"));
		expect(registry.list().map((entry) => entry.id)).toEqual([
			"background",
			"grid",
			"tokens-a",
			"tokens-b",
			"fog",
		]);
		expect(registry.forLayer("tokens").map((entry) => entry.id)).toEqual([
			"tokens-a",
			"tokens-b",
		]);
	});

	test("registering the same renderer id twice throws; unregister frees it", () => {
		const registry = new LayerRendererRegistry();
		const unregister = registry.register(renderer("tokens", "tokens"));
		expect(() => registry.register(renderer("tokens", "tokens"))).toThrow();
		expect(registry.has("tokens")).toBe(true);
		unregister();
		expect(registry.has("tokens")).toBe(false);
		registry.register(renderer("tokens", "tokens"));
		expect(registry.has("tokens")).toBe(true);
	});
});

describe("map tool registry and switcher", () => {
	const context = {} as MapToolContext;

	function trackedTool(log: string[], name: string): MapTool {
		return {
			activate: () => log.push(`${name}:activate`),
			deactivate: () => log.push(`${name}:deactivate`),
			destroy: () => log.push(`${name}:destroy`),
		};
	}

	test("modes cover the shared interaction tools", () => {
		expect([...MAP_TOOL_MODES]).toEqual([
			"select",
			"target",
			"ruler",
			"template",
			"drawing",
			"tile",
			"note",
			"fog",
			"wall",
			"light",
			"sound",
			"region",
		]);
	});

	test("switching deactivates and destroys the old tool before activating the new one", () => {
		const log: string[] = [];
		const registry = new ToolRegistry();
		registry.register({
			mode: "select",
			create: () => trackedTool(log, "select"),
		});
		registry.register({
			mode: "ruler",
			create: () => trackedTool(log, "ruler"),
		});
		const switcher = new ToolSwitcher(registry, context);
		expect(switcher.set("select")).toBe(true);
		expect(switcher.set("ruler")).toBe(true);
		expect(log).toEqual([
			"select:activate",
			"select:deactivate",
			"select:destroy",
			"ruler:activate",
		]);
		expect(switcher.mode).toBe("ruler");
	});

	test("setting the active mode again is a no-op", () => {
		const log: string[] = [];
		const registry = new ToolRegistry();
		registry.register({
			mode: "select",
			create: () => trackedTool(log, "select"),
		});
		const switcher = new ToolSwitcher(registry, context);
		switcher.set("select");
		switcher.set("select");
		expect(log).toEqual(["select:activate"]);
	});

	test("an unregistered mode is ignored and keeps the current tool", () => {
		const log: string[] = [];
		const registry = new ToolRegistry();
		registry.register({
			mode: "select",
			create: () => trackedTool(log, "select"),
		});
		const switcher = new ToolSwitcher(registry, context);
		switcher.set("select");
		expect(switcher.set("fog")).toBe(false);
		expect(switcher.mode).toBe("select");
		expect(registry.modes()).toEqual(["select"]);
	});

	test("clear tears down the current tool", () => {
		const log: string[] = [];
		const registry = new ToolRegistry();
		registry.register({
			mode: "note",
			create: () => trackedTool(log, "note"),
		});
		const switcher = new ToolSwitcher(registry, context);
		switcher.set("note");
		switcher.clear();
		expect(switcher.mode).toBeNull();
		expect(log).toEqual(["note:activate", "note:deactivate", "note:destroy"]);
	});

	test("duplicate tool modes are rejected", () => {
		const registry = new ToolRegistry();
		registry.register({ mode: "select", create: () => ({}) });
		expect(() =>
			registry.register({ mode: "select", create: () => ({}) }),
		).toThrow();
	});
});

describe("typed emitter and disposables", () => {
	test("emit reaches subscribers; unsubscribe stops delivery", () => {
		const emitter = new TypedEmitter<{ viewport: { scale: number } }>();
		const seen: number[] = [];
		const off = emitter.on("viewport", ({ scale }) => seen.push(scale));
		emitter.emit("viewport", { scale: 1 });
		off();
		emitter.emit("viewport", { scale: 2 });
		expect(seen).toEqual([1]);
		expect(emitter.listenerCount()).toBe(0);
	});

	test("a listener may unsubscribe itself during emit without skipping others", () => {
		const emitter = new TypedEmitter<{ tick: number }>();
		const seen: string[] = [];
		const offFirst = emitter.on("tick", () => {
			seen.push("first");
			offFirst();
		});
		emitter.on("tick", () => seen.push("second"));
		emitter.emit("tick", 1);
		emitter.emit("tick", 2);
		expect(seen).toEqual(["first", "second", "second"]);
	});

	test("clear removes every listener", () => {
		const emitter = new TypedEmitter<{ a: undefined; b: undefined }>();
		emitter.on("a", () => undefined);
		emitter.on("b", () => undefined);
		expect(emitter.listenerCount()).toBe(2);
		emitter.clear();
		expect(emitter.listenerCount()).toBe(0);
	});

	test("DisposableBag disposes in reverse order, once, and disposes late additions immediately", () => {
		const bag = new DisposableBag();
		const log: string[] = [];
		bag.add(() => log.push("a"));
		bag.add(() => {
			throw new Error("boom");
		});
		bag.add(() => log.push("c"));
		bag.dispose();
		bag.dispose();
		expect(log).toEqual(["c", "a"]);
		bag.add(() => log.push("late"));
		expect(log).toEqual(["c", "a", "late"]);
		expect(bag.isDisposed).toBe(true);
	});
});
