import { describe, expect, test } from "bun:test";
import {
	coc7e,
	daggerheart,
	defaultMapConfig,
	dnd5r,
	type MapConfig,
	type MapPoint,
	type MeasurementPolicy,
	NEUTRAL_MEASUREMENT_POLICY,
	RegionData,
} from "@cogm/shared";
import { gridFromConfig } from "../src/features/map/engine/renderers/grid-lines";
import {
	type MapPointerEvent,
	type MapTool,
	type MapToolRegistration,
	ToolRegistry,
} from "../src/features/map/engine/tools";
import {
	getTokenDragRuler,
	publishTokenDragRuler,
} from "../src/features/map/measure/drag-ruler";
import {
	type LabelSize,
	placeTokenLabel,
} from "../src/features/map/measure/label-pool";
import { createMeasureContext } from "../src/features/map/measure/measure-context";
import {
	COMPACT_CANVAS_HEIGHT_PX,
	COMPACT_CANVAS_WIDTH_PX,
	isCompactCanvas,
} from "../src/features/map/measure/panel-layout";
import {
	RULER_KEEPALIVE_MS,
	RulerBroadcaster,
} from "../src/features/map/measure/ruler-broadcaster";
import { RulerController } from "../src/features/map/measure/ruler-controller";
import {
	dedupePath,
	formatDistance,
	rulerLabels,
	totalLabelText,
} from "../src/features/map/measure/ruler-labels";
import {
	addRulerWaypoint,
	EMPTY_RULER,
	effectiveSnap,
	isRulerActive,
	MAX_RULER_POINTS,
	moveRulerEnd,
	removeRulerWaypoint,
	rulerPath,
	snapRulerPoint,
	startRuler,
} from "../src/features/map/measure/ruler-model";
import { collectDrawRulers } from "../src/features/map/measure/ruler-renderer";
import {
	RULER_SLOP_MOUSE_PX,
	RULER_SLOP_TOUCH_PX,
	RulerTool,
} from "../src/features/map/measure/ruler-tool";
import { createTrailingThrottle } from "../src/features/map/store/scene-doc-store";

function config(
	grid: Partial<MapConfig["grid"]> = {},
	measurement: MapConfig["measurement"] = {},
): MapConfig {
	return defaultMapConfig({
		grid: {
			type: "square",
			size: 100,
			distance: 5,
			units: "ft",
			color: "#000000",
			alpha: 0.4,
			offsetX: 0,
			offsetY: 0,
			...grid,
		},
		canvas: { width: 2000, height: 2000 },
		padding: 0,
		measurement,
	});
}

const p = (x: number, y: number): MapPoint => ({ x, y });

test("Daggerheart scene profiles select the ruler's localized distance band", () => {
	const path = [p(50, 50), p(150, 50)];
	const policy = daggerheart.daggerheartMeasurementPolicy;
	const byCell = createMeasureContext(config({ distance: 10 }), policy);
	const byFeet = createMeasureContext(
		config({ distance: 10 }, { rangeProfile: "foundry-feet" }),
		policy,
	);
	expect(rulerLabels(byCell, path).total?.band).toBe("近战");
	expect(rulerLabels(byFeet, path).total?.band).toBe("很近");
});

describe("ruler model", () => {
	test("start, move and path", () => {
		let state = startRuler(p(50, 50));
		expect(isRulerActive(state)).toBe(true);
		expect(rulerPath(state)).toEqual([p(50, 50)]);
		state = moveRulerEnd(state, p(350, 50));
		expect(rulerPath(state)).toEqual([p(50, 50), p(350, 50)]);
		// moving to the same spot keeps the same reference
		expect(moveRulerEnd(state, p(350, 50))).toBe(state);
	});

	test("an idle ruler has no path and ignores edits", () => {
		expect(isRulerActive(EMPTY_RULER)).toBe(false);
		expect(rulerPath(EMPTY_RULER)).toEqual([]);
		expect(moveRulerEnd(EMPTY_RULER, p(1, 1))).toBe(EMPTY_RULER);
		expect(addRulerWaypoint(EMPTY_RULER)).toBe(EMPTY_RULER);
		expect(removeRulerWaypoint(EMPTY_RULER)).toBe(EMPTY_RULER);
	});

	test("waypoints are added at the live end and removed from the back", () => {
		let state = moveRulerEnd(startRuler(p(50, 50)), p(250, 50));
		state = addRulerWaypoint(state);
		expect(state.waypoints).toEqual([p(50, 50), p(250, 50)]);
		state = moveRulerEnd(state, p(250, 250));
		state = addRulerWaypoint(state);
		expect(state.waypoints).toEqual([p(50, 50), p(250, 50), p(250, 250)]);
		state = moveRulerEnd(state, p(450, 250));
		expect(rulerPath(state)).toEqual([
			p(50, 50),
			p(250, 50),
			p(250, 250),
			p(450, 250),
		]);

		state = removeRulerWaypoint(state);
		expect(rulerPath(state)).toEqual([p(50, 50), p(250, 50), p(450, 250)]);
		state = removeRulerWaypoint(state);
		expect(rulerPath(state)).toEqual([p(50, 50), p(450, 250)]);
		// the origin cannot be removed
		expect(removeRulerWaypoint(state)).toBe(state);
	});

	test("adding a waypoint on top of the last one is ignored", () => {
		const fresh = startRuler(p(50, 50));
		expect(addRulerWaypoint(fresh)).toBe(fresh);
		const moved = addRulerWaypoint(moveRulerEnd(fresh, p(150, 50)));
		expect(addRulerWaypoint(moved)).toBe(moved);
		expect(rulerPath(moved)).toEqual([p(50, 50), p(150, 50)]);
	});

	test("never exceeds the protocol point limit", () => {
		let state = startRuler(p(0, 0));
		for (let index = 1; index < MAX_RULER_POINTS + 10; index += 1) {
			state = addRulerWaypoint(moveRulerEnd(state, p(index * 10, 0)));
		}
		state = moveRulerEnd(state, p(99_999, 0));
		expect(rulerPath(state).length).toBeLessThanOrEqual(MAX_RULER_POINTS);
		expect(state.waypoints.length).toBe(MAX_RULER_POINTS - 1);
	});

	test("snapping targets cell centres, can be toggled and is off on gridless", () => {
		const square = gridFromConfig(config().grid);
		expect(snapRulerPoint(square, p(130, 170), true)).toEqual(p(150, 150));
		expect(snapRulerPoint(square, p(130, 170), false)).toEqual(p(130, 170));
		const gridless = gridFromConfig(config({ type: "gridless" }).grid);
		expect(snapRulerPoint(gridless, p(130.5, 170.5), true)).toEqual(
			p(130.5, 170.5),
		);
		const hex = gridFromConfig(config({ type: "hex-rows-odd" }).grid);
		const center = hex.getCenter(hex.getOffset(p(300, 300)));
		expect(snapRulerPoint(hex, p(center.x + 3, center.y - 2), true)).toEqual(
			center,
		);
	});

	test("Shift inverts the snap default", () => {
		expect(effectiveSnap(true, false)).toBe(true);
		expect(effectiveSnap(true, true)).toBe(false);
		expect(effectiveSnap(false, false)).toBe(false);
		expect(effectiveSnap(false, true)).toBe(true);
	});
});

describe("ruler labels per measurement policy", () => {
	const path = [p(50, 50), p(350, 450)]; // 3 columns, 4 rows apart

	test("formatDistance rounds to one decimal and omits empty units", () => {
		expect(formatDistance(7.0710678, "m")).toBe("7.1 m");
		expect(formatDistance(20, "ft")).toBe("20 ft");
		expect(formatDistance(0.04, "m")).toBe("0 m");
		expect(formatDistance(12, "")).toBe("12");
	});

	test("coc7e measures exact metres", () => {
		const ctx = createMeasureContext(
			config({ distance: 1, units: "m" }),
			coc7e.coc7eMeasurementPolicy,
		);
		expect(ctx.diagonals).toBe("exact");
		const labels = rulerLabels(ctx, path);
		expect(labels.total?.distance).toBeCloseTo(5, 6);
		expect(labels.total?.text).toBe("5 m");
		expect(labels.segments).toEqual([]);
	});

	test("coc7e fractional distances keep one decimal", () => {
		const ctx = createMeasureContext(
			config({ distance: 1, units: "m" }),
			coc7e.coc7eMeasurementPolicy,
		);
		expect(rulerLabels(ctx, [p(50, 50), p(250, 250)]).total?.text).toBe(
			"2.8 m",
		);
	});

	test("dnd5r measures equidistant five-foot squares", () => {
		const ctx = createMeasureContext(config(), dnd5r.dnd5rMeasurementPolicy);
		expect(ctx.diagonals).toBe("equidistant");
		const labels = rulerLabels(ctx, path);
		expect(labels.total?.text).toBe("20 ft");
		// a pure diagonal costs one square per step
		expect(rulerLabels(ctx, [p(50, 50), p(350, 350)]).total?.text).toBe(
			"15 ft",
		);
	});

	test("the scene may pick another diagonal rule the policy allows", () => {
		const alternating = createMeasureContext(
			config({}, { diagonals: "alternating-1-2-1" }),
			dnd5r.dnd5rMeasurementPolicy,
		);
		expect(alternating.diagonals).toBe("alternating-1-2-1");
		// 3 diagonal steps cost 1 + 2 + 1 squares
		expect(rulerLabels(alternating, [p(50, 50), p(350, 350)]).total?.text).toBe(
			"20 ft",
		);

		// coc7e allows equidistant too
		const equi = createMeasureContext(
			config({ distance: 1, units: "m" }, { diagonals: "equidistant" }),
			coc7e.coc7eMeasurementPolicy,
		);
		expect(rulerLabels(equi, path).total?.text).toBe("4 m");
	});

	test("a diagonal rule the policy does not allow is ignored", () => {
		const ctx = createMeasureContext(
			config({}, { diagonals: "rectilinear" }),
			dnd5r.dnd5rMeasurementPolicy,
		);
		expect(ctx.diagonals).toBe("equidistant");
		expect(rulerLabels(ctx, path).total?.text).toBe("20 ft");
	});

	test("units come from the scene, falling back to the rule default", () => {
		const scene = createMeasureContext(
			config({ units: "尺" }),
			dnd5r.dnd5rMeasurementPolicy,
		);
		expect(scene.units).toBe("尺");
		const blank = createMeasureContext(
			config({ units: "" }),
			dnd5r.dnd5rMeasurementPolicy,
		);
		expect(blank.units).toBe("ft");
	});

	test("a missing policy falls back to the neutral exact policy", () => {
		const ctx = createMeasureContext(config({ distance: 1, units: "" }), null);
		expect(ctx.policy).toBe(NEUTRAL_MEASUREMENT_POLICY);
		expect(rulerLabels(ctx, path).total?.text).toBe("5");
	});

	test("multi-segment paths label every segment and the total", () => {
		const ctx = createMeasureContext(config(), dnd5r.dnd5rMeasurementPolicy);
		const labels = rulerLabels(ctx, [p(50, 50), p(350, 50), p(350, 250)]);
		expect(labels.segments.map((segment) => segment.text)).toEqual([
			"15 ft",
			"10 ft",
		]);
		expect(labels.segments[0]?.at).toEqual(p(200, 50));
		expect(labels.total?.text).toBe("25 ft");
		expect(labels.total?.at).toEqual(p(350, 250));
		expect(labels.result.segments.at(-1)?.cumulativeDistance).toBe(25);
	});

	test("an optional range band shows after the total", () => {
		const banded: MeasurementPolicy = {
			...coc7e.coc7eMeasurementPolicy,
			rangeBand: (distance) => (distance <= 3 ? "近距离" : "远距离"),
		};
		const ctx = createMeasureContext(
			config({ distance: 1, units: "m" }),
			banded,
		);
		const near = rulerLabels(ctx, [p(50, 50), p(250, 50)]);
		expect(near.total?.band).toBe("近距离");
		expect(totalLabelText(near.total!)).toBe("2 m · 近距离");
		const far = rulerLabels(ctx, [p(50, 50), p(850, 50)]);
		expect(totalLabelText(far.total!)).toBe("8 m · 远距离");
		// rules without bands show only the distance
		const plain = createMeasureContext(config(), dnd5r.dnd5rMeasurementPolicy);
		expect(rulerLabels(plain, path).total?.band).toBeNull();
	});

	test("hex grids measure in hex steps", () => {
		const ctx = createMeasureContext(
			config({ type: "hex-rows-odd", distance: 5, units: "ft" }),
			dnd5r.dnd5rMeasurementPolicy,
		);
		const a = ctx.grid.getCenter({ i: 3, j: 3 });
		let b = { i: 3, j: 3 };
		for (let step = 0; step < 4; step += 1) {
			b = ctx.grid.getNeighbors(b)[0]!;
		}
		const labels = rulerLabels(ctx, [a, ctx.grid.getCenter(b)]);
		expect(labels.total?.text).toBe("20 ft");
	});

	test("no segments or a single point produce no label", () => {
		const ctx = createMeasureContext(config(), dnd5r.dnd5rMeasurementPolicy);
		expect(rulerLabels(ctx, []).total).toBeNull();
		expect(rulerLabels(ctx, [p(50, 50)]).total).toBeNull();
		expect(rulerLabels(ctx, [p(50, 50), p(50, 50)]).total).toBeNull();
		expect(dedupePath([p(1, 1), p(1, 1), p(2, 2), p(2, 2), p(1, 1)])).toEqual([
			p(1, 1),
			p(2, 2),
			p(1, 1),
		]);
	});

	test("ordinary rulers show geometric distance while movement labels apply difficult terrain cost", () => {
		const region = RegionData.parse({
			shapes: [{ type: "rect", x: 100, y: 0, width: 100, height: 100 }],
			behaviors: [{ type: "difficultTerrain", multiplier: 2 }],
		});
		const banded: MeasurementPolicy = {
			...dnd5r.dnd5rMeasurementPolicy,
			rangeBand: (distance) => (distance <= 10 ? "近" : "远"),
		};
		const ctx = createMeasureContext(
			config({ distance: 5, units: "ft" }),
			banded,
			[region],
		);
		const path = [p(50, 50), p(250, 50)];
		const distance = rulerLabels(ctx, path);
		expect(distance.total?.text).toBe("10 ft");
		expect(distance.total?.band).toBe("近");
		const movement = rulerLabels(ctx, path, "movement");
		expect(movement.total?.text).toBe("15 ft");
		expect(movement.result.total).toBe(15);
		expect(movement.total?.band).toBe("近");
		expect(movement.segments).toEqual([]);
	});

	test("movement labels stay geometric for rules without terrain cost or regions", () => {
		const ctx = createMeasureContext(
			config({ distance: 1, units: "m" }),
			coc7e.coc7eMeasurementPolicy,
		);
		expect(
			rulerLabels(ctx, [p(0, 50), p(200, 50)], "movement").total?.text,
		).toBe("2 m");
	});
});

// ---------- 广播 ----------

function fakeClock() {
	let now = 0;
	const timers = new Map<number, { at: number; fn: () => void }>();
	let nextId = 1;
	return {
		clock: {
			setTimeout: (fn: () => void, ms: number) => {
				const id = nextId++;
				timers.set(id, { at: now + ms, fn });
				return id;
			},
			clearTimeout: (handle: unknown) => {
				timers.delete(handle as number);
			},
		},
		advance(ms: number) {
			const target = now + ms;
			for (;;) {
				const due = [...timers.entries()]
					.filter(([, timer]) => timer.at <= target)
					.sort((a, b) => a[1].at - b[1].at)[0];
				if (!due) {
					break;
				}
				timers.delete(due[0]);
				now = due[1].at;
				due[1].fn();
			}
			now = target;
		},
		pending: () => timers.size,
	};
}

type Sent = { path: readonly MapPoint[]; gmOnly: boolean };

function broadcaster() {
	const sent: Sent[] = [];
	const fake = fakeClock();
	const instance = new RulerBroadcaster(
		(path, options) => sent.push({ path, gmOnly: options.gmOnly }),
		fake.clock,
	);
	return { instance, sent, ...fake };
}

describe("ruler broadcaster", () => {
	const path = [p(0, 0), p(100, 0)];

	test("identical paths are not resent", () => {
		const { instance, sent } = broadcaster();
		instance.publish(path, false);
		instance.publish([p(0, 0), p(100, 0)], false);
		expect(sent).toHaveLength(1);
		instance.publish([p(0, 0), p(200, 0)], false);
		expect(sent).toHaveLength(2);
	});

	test("the path is resent periodically so the receiver does not expire it", () => {
		const { instance, sent, advance } = broadcaster();
		instance.publish(path, false);
		advance(RULER_KEEPALIVE_MS - 1);
		expect(sent).toHaveLength(1);
		advance(1);
		expect(sent).toHaveLength(2);
		advance(RULER_KEEPALIVE_MS);
		expect(sent).toHaveLength(3);
		expect(sent.every((entry) => entry.path.length === 2)).toBe(true);
		// the keepalive interval stays well below the receiver's 15 s expiry
		expect(RULER_KEEPALIVE_MS).toBeLessThan(15_000);
	});

	test("clearing sends one empty path and stops the keepalive", () => {
		const { instance, sent, advance, pending } = broadcaster();
		instance.publish(path, false);
		instance.clear();
		expect(sent.at(-1)).toEqual({ path: [], gmOnly: false });
		expect(pending()).toBe(0);
		const count = sent.length;
		instance.clear();
		instance.publish([], false);
		advance(RULER_KEEPALIVE_MS * 3);
		expect(sent).toHaveLength(count);
	});

	test("never clears something that was never sent", () => {
		const { instance, sent } = broadcaster();
		instance.clear();
		instance.publish([], true);
		expect(sent).toEqual([]);
	});

	test("a GM-only ruler clears as GM-only", () => {
		const { instance, sent } = broadcaster();
		instance.publish(path, true);
		instance.clear();
		expect(sent).toEqual([
			{ path, gmOnly: true },
			{ path: [], gmOnly: true },
		]);
	});

	test("going public to GM-only first wipes the public copy", () => {
		const { instance, sent } = broadcaster();
		instance.publish(path, false);
		instance.publish(path, true);
		expect(sent).toEqual([
			{ path, gmOnly: false },
			{ path: [], gmOnly: false },
			{ path, gmOnly: true },
		]);
		// the other direction needs no wipe: the new public copy replaces the sender's entry
		instance.publish(path, false);
		expect(sent.at(-1)).toEqual({ path, gmOnly: false });
		expect(sent).toHaveLength(4);
	});

	test("dispose stops the timer without sending anything", () => {
		const { instance, sent, pending } = broadcaster();
		instance.publish(path, false);
		instance.dispose();
		expect(pending()).toBe(0);
		expect(sent).toHaveLength(1);
	});
});

describe("ruler broadcast throttling", () => {
	/** 与 `SessionTempChannel` 同款的发送链：控制器 → 去重广播 → 15Hz 尾随节流，清除立即发送 */
	function pipeline() {
		const wire: Array<{ at: number; waypoints: number }> = [];
		let now = 0;
		const timers = new Map<number, { at: number; fn: () => void }>();
		let nextId = 1;
		const throttle = createTrailingThrottle<number>(
			1000 / 15,
			(waypoints) => wire.push({ at: now, waypoints }),
			{
				now: () => now,
				setTimeout: (fn, ms) => {
					const id = nextId++;
					timers.set(id, { at: now + ms, fn });
					return id;
				},
				clearTimeout: (handle) => {
					timers.delete(handle as number);
				},
			},
		);
		const keepalive = fakeClock();
		const controller = new RulerController({
			broadcaster: new RulerBroadcaster((path) => {
				if (path.length === 0) {
					throttle.flush(0);
				} else {
					throttle.push(path.length);
				}
			}, keepalive.clock),
			canBroadcast: () => true,
		});
		return {
			controller,
			wire,
			advance(ms: number) {
				const target = now + ms;
				for (;;) {
					const due = [...timers.entries()]
						.filter(([, timer]) => timer.at <= target)
						.sort((a, b) => a[1].at - b[1].at)[0];
					if (!due) {
						break;
					}
					timers.delete(due[0]);
					now = due[1].at;
					due[1].fn();
				}
				now = target;
				keepalive.advance(ms);
			},
		};
	}

	test("a burst of moves sends the first immediately and the latest once per window", () => {
		const { controller, wire, advance } = pipeline();
		controller.begin(p(50, 50));
		for (let step = 1; step <= 50; step += 1) {
			controller.moveEnd(p(50 + step * 10, 50));
		}
		// first move went out at once, the other 49 collapsed into one pending send
		expect(wire).toHaveLength(1);
		advance(100);
		expect(wire).toHaveLength(2);
		// nothing more to send until something changes
		advance(1000);
		expect(wire).toHaveLength(2);
	});

	test("clearing is immediate even inside the throttle window", () => {
		const { controller, wire } = pipeline();
		controller.begin(p(50, 50));
		controller.moveEnd(p(150, 50));
		controller.moveEnd(p(250, 50));
		controller.clear();
		expect(wire.at(-1)?.waypoints).toBe(0);
	});
});

// ---------- 控制器 ----------

describe("ruler controller", () => {
	function setup(canBroadcast = true) {
		const sent: Sent[] = [];
		const fake = fakeClock();
		const controller = new RulerController({
			broadcaster: new RulerBroadcaster(
				(path, options) => sent.push({ path, gmOnly: options.gmOnly }),
				fake.clock,
			),
			canBroadcast: () => canBroadcast,
		});
		return { controller, sent };
	}

	test("phases follow begin, place, resume and clear", () => {
		const { controller } = setup();
		expect(controller.getSnapshot().phase).toBe("idle");
		controller.begin(p(50, 50));
		expect(controller.getSnapshot().phase).toBe("dragging");
		controller.moveEnd(p(250, 50));
		controller.place();
		expect(controller.getSnapshot().phase).toBe("placed");
		controller.resume();
		expect(controller.getSnapshot().phase).toBe("dragging");
		controller.clear();
		expect(controller.getSnapshot().phase).toBe("idle");
		expect(controller.getSnapshot().path).toEqual([]);
	});

	test("broadcasts only once there is something to see, then the clear", () => {
		const { controller, sent } = setup();
		controller.begin(p(50, 50));
		expect(sent).toEqual([]);
		controller.moveEnd(p(250, 50));
		expect(sent.at(-1)?.path).toEqual([p(50, 50), p(250, 50)]);
		controller.addWaypoint();
		controller.moveEnd(p(250, 250));
		expect(sent.at(-1)?.path).toEqual([p(50, 50), p(250, 50), p(250, 250)]);
		controller.clear();
		expect(sent.at(-1)?.path).toEqual([]);
	});

	test("the GM-only flag rides along and is observable", () => {
		const { controller, sent } = setup();
		controller.setGmOnly(true);
		controller.begin(p(50, 50));
		controller.moveEnd(p(250, 50));
		expect(sent.at(-1)?.gmOnly).toBe(true);
		expect(controller.getSnapshot().gmOnly).toBe(true);
	});

	test("a seat that cannot broadcast measures locally only", () => {
		const { controller, sent } = setup(false);
		controller.begin(p(50, 50));
		controller.moveEnd(p(250, 50));
		expect(controller.getSnapshot().path).toHaveLength(2);
		expect(sent).toEqual([]);
	});

	test("subscribers are notified on every change and can unsubscribe", () => {
		const { controller } = setup();
		let count = 0;
		const off = controller.subscribe(() => {
			count += 1;
		});
		controller.begin(p(50, 50));
		controller.moveEnd(p(150, 50));
		controller.moveEnd(p(150, 50));
		expect(count).toBe(2);
		off();
		controller.clear();
		expect(count).toBe(2);
	});

	test("snap toggles only notify on a real change", () => {
		const { controller } = setup();
		let count = 0;
		controller.subscribe(() => {
			count += 1;
		});
		controller.setSnap(true);
		controller.setSnap(false);
		controller.setSnap(false);
		expect(count).toBe(1);
		expect(controller.getSnapshot().snap).toBe(false);
	});
});

// ---------- 工具 ----------

function event(
	x: number,
	y: number,
	extra: Partial<MapPointerEvent> = {},
): MapPointerEvent {
	return {
		world: p(x, y),
		screen: p(x, y),
		button: 0,
		buttons: 1,
		pointerId: 1,
		pointerType: "mouse",
		isPrimary: true,
		shiftKey: false,
		ctrlKey: false,
		altKey: false,
		metaKey: false,
		original: undefined as never,
		...extra,
	};
}

function key(name: string): KeyboardEvent {
	return { key: name } as KeyboardEvent;
}

function toolHarness(
	options: {
		transient?: boolean;
		policyGrid?: Partial<MapConfig["grid"]>;
	} = {},
) {
	const sent: Sent[] = [];
	const fake = fakeClock();
	const controller = new RulerController({
		broadcaster: new RulerBroadcaster(
			(path, sendOptions) => sent.push({ path, gmOnly: sendOptions.gmOnly }),
			fake.clock,
		),
		canBroadcast: () => true,
	});
	const tool = new RulerTool({
		engine: { config: config(options.policyGrid) },
		controller,
		transient: options.transient,
	});
	const path = () => controller.getSnapshot().path;
	return { tool, controller, sent, path };
}

describe("ruler tool", () => {
	test("pressing starts a measurement at the snapped cell centre and captures the gesture", () => {
		const h = toolHarness();
		expect(h.tool.onPointerDown(event(130, 170))).toBe(true);
		expect(h.controller.getSnapshot().phase).toBe("dragging");
		expect(h.path()).toEqual([p(150, 150)]);
	});

	test("dragging stretches the end and releasing leaves a placed ruler", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(400, 150));
		h.tool.onPointerMove(event(449, 168));
		expect(h.path()).toEqual([p(150, 150), p(450, 150)]);
		h.tool.onPointerUp(event(449, 168));
		expect(h.controller.getSnapshot().phase).toBe("placed");
		expect(h.path()).toEqual([p(150, 150), p(450, 150)]);
		expect(h.sent.at(-1)?.path).toEqual([p(150, 150), p(450, 150)]);
	});

	test("movement within the slop is not a drag", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(150 + RULER_SLOP_MOUSE_PX, 150));
		expect(h.path()).toEqual([p(150, 150)]);
		h.tool.onPointerUp(event(150 + RULER_SLOP_MOUSE_PX, 150));
		// a click: the origin is placed and waits for waypoints
		expect(h.controller.getSnapshot().phase).toBe("placed");
		expect(h.path()).toEqual([p(150, 150)]);
	});

	test("touch needs a larger movement before it counts as a drag", () => {
		const h = toolHarness();
		const touch = { pointerType: "touch" as const };
		h.tool.onPointerDown(event(150, 150, touch));
		// beyond the mouse slop but within the touch slop: still a press
		h.tool.onPointerMove(event(150 + RULER_SLOP_MOUSE_PX + 2, 150, touch));
		expect(h.path()).toEqual([p(150, 150)]);
		h.tool.onPointerMove(event(150 + RULER_SLOP_TOUCH_PX + 190, 150, touch));
		expect(h.path()).toEqual([p(150, 150), p(350, 150)]);
	});

	test("clicking adds a waypoint at each tapped spot after the origin is placed", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerUp(event(150, 150));
		// mouse hover makes the end follow the pointer
		h.tool.onPointerMove(event(350, 150, { buttons: 0 }));
		expect(h.path()).toEqual([p(150, 150), p(350, 150)]);
		h.tool.onPointerDown(event(350, 150));
		h.tool.onPointerUp(event(350, 150));
		expect(h.controller.getSnapshot().state.waypoints).toEqual([
			p(150, 150),
			p(350, 150),
		]);
		h.tool.onPointerMove(event(350, 450, { buttons: 0 }));
		h.tool.onPointerDown(event(350, 450));
		h.tool.onPointerUp(event(350, 450));
		expect(h.controller.getSnapshot().state.waypoints).toEqual([
			p(150, 150),
			p(350, 150),
			p(350, 450),
		]);
	});

	test("touch taps add waypoints without any hover", () => {
		const h = toolHarness();
		const touch = { pointerType: "touch" as const };
		h.tool.onPointerDown(event(150, 150, touch));
		h.tool.onPointerUp(event(150, 150, touch));
		h.tool.onPointerMove(event(450, 450, { ...touch, buttons: 0 }));
		// touch has no hover: the end stays at the origin
		expect(h.path()).toEqual([p(150, 150)]);
		h.tool.onPointerDown(event(450, 150, touch));
		h.tool.onPointerUp(event(450, 150, touch));
		expect(h.controller.getSnapshot().state.waypoints).toEqual([
			p(150, 150),
			p(450, 150),
		]);
		// a drag from the placed ruler extends from the last waypoint
		h.tool.onPointerDown(event(460, 160, touch));
		h.tool.onPointerMove(event(450, 400, touch));
		h.tool.onPointerUp(event(450, 400, touch));
		expect(h.path()).toEqual([p(150, 150), p(450, 150), p(450, 450)]);
	});

	test("Shift toggles snapping for the points it applies to", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(130, 170, { shiftKey: true }));
		expect(h.path()).toEqual([p(130, 170)]);
		h.tool.onPointerMove(event(331, 171, { shiftKey: true }));
		expect(h.path()).toEqual([p(130, 170), p(331, 171)]);
		h.tool.onPointerMove(event(331, 171));
		expect(h.path()).toEqual([p(130, 170), p(350, 150)]);
		// with snapping turned off by default Shift snaps instead
		h.controller.setSnap(false);
		h.tool.onPointerMove(event(331, 171, { shiftKey: true }));
		expect(h.path().at(-1)).toEqual(p(350, 150));
	});

	test("the Ctrl-drag instance clears itself on release and broadcasts the clear", () => {
		const h = toolHarness({ transient: true });
		h.tool.onPointerDown(event(150, 150, { ctrlKey: true }));
		h.tool.onPointerMove(event(450, 150, { ctrlKey: true }));
		expect(h.sent.at(-1)?.path).toEqual([p(150, 150), p(450, 150)]);
		h.tool.onPointerUp(event(450, 150, { ctrlKey: true }));
		expect(h.controller.getSnapshot().phase).toBe("idle");
		expect(h.sent.at(-1)?.path).toEqual([]);
	});

	test("Space adds a waypoint mid-drag, Backspace removes it", () => {
		const h = toolHarness({ transient: true });
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 150));
		expect(h.tool.onKeyDown(key(" "))).toBe(true);
		h.tool.onPointerMove(event(450, 450));
		expect(h.controller.getSnapshot().state.waypoints).toEqual([
			p(150, 150),
			p(450, 150),
		]);
		expect(h.path()).toEqual([p(150, 150), p(450, 150), p(450, 450)]);
		expect(h.tool.onKeyDown(key("Backspace"))).toBe(true);
		expect(h.path()).toEqual([p(150, 150), p(450, 450)]);
		// only the origin left: Backspace ends the measurement
		expect(h.tool.onKeyDown(key("Backspace"))).toBe(true);
		expect(h.controller.getSnapshot().phase).toBe("idle");
	});

	test("Escape and a right-click tap cancel; keys are ignored while idle", () => {
		const h = toolHarness();
		expect(h.tool.onKeyDown(key("Escape"))).toBe(false);
		expect(h.tool.onKeyDown(key(" "))).toBe(false);
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 150));
		h.tool.onPointerUp(event(450, 150));
		expect(h.tool.onKeyDown(key("Escape"))).toBe(true);
		expect(h.controller.getSnapshot().phase).toBe("idle");

		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerUp(event(150, 150));
		h.tool.onTap(event(300, 300, { button: 0 }));
		expect(h.controller.getSnapshot().phase).toBe("placed");
		h.tool.onTap(event(300, 300, { button: 2 }));
		expect(h.controller.getSnapshot().phase).toBe("idle");
		expect(h.sent.at(-1)?.path).toEqual([]);
	});

	test("secondary buttons and extra pointers leave the gesture to the viewport", () => {
		const h = toolHarness();
		expect(h.tool.onPointerDown(event(150, 150, { button: 2 }))).toBe(false);
		expect(h.tool.onPointerDown(event(150, 150, { isPrimary: false }))).toBe(
			false,
		);
		expect(h.controller.getSnapshot().phase).toBe("idle");
	});

	test("a cancelled drag keeps the placed ruler, a cancelled first press clears it", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerCancel();
		expect(h.controller.getSnapshot().phase).toBe("idle");

		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 150));
		h.tool.onPointerCancel();
		expect(h.controller.getSnapshot().phase).toBe("placed");
		expect(h.path()).toEqual([p(150, 150), p(450, 150)]);
	});

	test("leaving the mode removes the ruler for everyone", () => {
		const h = toolHarness();
		h.tool.onPointerDown(event(150, 150));
		h.tool.onPointerMove(event(450, 150));
		h.tool.onPointerUp(event(450, 150));
		h.tool.deactivate();
		expect(h.controller.getSnapshot().phase).toBe("idle");
		expect(h.sent.at(-1)?.path).toEqual([]);
	});

	test("gridless scenes measure the exact pointer positions", () => {
		const h = toolHarness({ policyGrid: { type: "gridless" } });
		h.tool.onPointerDown(event(130, 170));
		h.tool.onPointerMove(event(331, 171));
		expect(h.path()).toEqual([p(130, 170), p(331, 171)]);
	});
});

describe("token drag label placement", () => {
	const visible = { x: 0, y: 0, width: 800, height: 600 };
	const labelSize: LabelSize = { width: 60, height: 24 };

	test("places the label above the token by its real half height plus gap at any zoom", () => {
		const normal = placeTokenLabel({
			center: p(400, 300),
			tokenSize: { width: 100, height: 100 },
			labelSize,
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(normal).toEqual({ side: "above", at: p(400, 230) });
		const zoomed = placeTokenLabel({
			center: p(400, 300),
			tokenSize: { width: 100, height: 100 },
			labelSize,
			viewScale: 2,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(zoomed.side).toBe("above");
		expect(zoomed.at.y).toBeCloseTo(240);
	});

	test("switches to the visible side near the top and stays above near the bottom", () => {
		const top = placeTokenLabel({
			center: p(400, 30),
			tokenSize: { width: 100, height: 100 },
			labelSize,
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(top).toEqual({ side: "below", at: p(400, 100) });
		const bottom = placeTokenLabel({
			center: p(400, 570),
			tokenSize: { width: 100, height: 100 },
			labelSize,
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(bottom).toEqual({ side: "above", at: p(400, 500) });
	});

	test("huge tokens and viewport edges keep the label inside visible bounds", () => {
		const huge = placeTokenLabel({
			center: p(400, 300),
			tokenSize: { width: 2000, height: 2000 },
			labelSize,
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(huge.side).toBe("above");
		expect(huge.at.y).toBeGreaterThanOrEqual(8 + 12);
		expect(huge.at.y).toBeLessThanOrEqual(600 - 8 - 12);
		const nearRight = placeTokenLabel({
			center: p(790, 300),
			tokenSize: { width: 100, height: 100 },
			labelSize: { width: 80, height: 24 },
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(nearRight.at.x).toBe(800 - 8 - 40);
		const nearLeft = placeTokenLabel({
			center: p(-50, 300),
			tokenSize: { width: 100, height: 100 },
			labelSize,
			viewScale: 1,
			visible,
			gap: 8,
			margin: 8,
		});
		expect(nearLeft.at.x).toBe(8 + 30);
	});
});

describe("ruler renderer drag source", () => {
	test("the local drag ruler joins the draw list without touching remote temp rulers", () => {
		const engine = {};
		const local = {
			phase: "idle",
			state: EMPTY_RULER,
			path: [],
			snap: true,
			gmOnly: false,
		} as const;
		const remote = {
			peer: {
				waypoints: [p(0, 0), p(100, 0)],
				color: "red",
				name: "Peer",
				gmOnly: false,
				updatedAt: 0,
				holderKey: "peer",
				isGm: false,
			},
		};
		const list = () =>
			collectDrawRulers({
				remote,
				local,
				drag: getTokenDragRuler(engine),
				selectionColor: 0x112233,
				resolveColor: () => 0x445566,
			});
		expect(list().map((ruler) => [ruler.key, ruler.kind])).toEqual([
			["peer", "ruler"],
		]);
		publishTokenDragRuler(engine, {
			path: [p(50, 50), p(250, 50)],
			size: { width: 100, height: 100 },
		});
		expect(list().map((ruler) => [ruler.key, ruler.kind])).toEqual([
			["peer", "ruler"],
			["token-drag", "drag"],
		]);
		expect(list()[1]).toMatchObject({
			path: [p(50, 50), p(250, 50)],
			tokenSize: { width: 100, height: 100 },
			owner: null,
		});
		expect(Object.keys(remote)).toEqual(["peer"]);
		expect(remote.peer.waypoints).toEqual([p(0, 0), p(100, 0)]);
		publishTokenDragRuler(engine, null);
		expect(list().map((ruler) => ruler.key)).toEqual(["peer"]);
	});
});

describe("ruler Ctrl-drag registration", () => {
	test("the chord is offered for the listed modes only", () => {
		const registry = new ToolRegistry();
		const dummy = {} as MapTool;
		const registration: MapToolRegistration = {
			mode: "ruler",
			create: () => dummy,
			chord: { modifier: "ctrl", modes: ["select"], create: () => dummy },
		};
		registry.register(registration);
		expect(registry.findChord("select", "ctrl")).toBe(registration.chord);
		expect(registry.findChord("template", "ctrl")).toBeUndefined();
		expect(registry.findChord(null, "ctrl")).toBeUndefined();
		registry.register({ mode: "select", create: () => dummy });
		expect(registry.findChord("select", "ctrl")).toBe(registration.chord);
	});
});

describe("measure panel layout", () => {
	test("a phone-sized canvas gets the compact layout, a desktop one does not", () => {
		expect(isCompactCanvas({ width: 374, height: 338 })).toBe(true);
		expect(isCompactCanvas({ width: 1280, height: 800 })).toBe(false);
		// narrow desktop windows and short landscape phones are compact too
		expect(
			isCompactCanvas({ width: COMPACT_CANVAS_WIDTH_PX - 1, height: 900 }),
		).toBe(true);
		expect(
			isCompactCanvas({ width: 900, height: COMPACT_CANVAS_HEIGHT_PX - 1 }),
		).toBe(true);
		expect(
			isCompactCanvas({
				width: COMPACT_CANVAS_WIDTH_PX,
				height: COMPACT_CANVAS_HEIGHT_PX,
			}),
		).toBe(false);
	});
});
