import { describe, expect, test } from "bun:test";
import {
	AlignState,
	handleForTap,
	nearestHandle,
} from "../src/features/map/align/align-state";
import { AlignTool } from "../src/features/map/align/align-tool";
import type { MapPointerEvent } from "../src/features/map/engine/tools";

function pointer(x: number, y: number, over: Partial<MapPointerEvent> = {}): MapPointerEvent {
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
		original: {} as never,
		...over,
	};
}

function tool(scale = 1) {
	const state = new AlignState();
	const instance = new AlignTool({ engine: { getView: () => ({ center: { x: 0, y: 0 }, scale }) }, state });
	return { state, tool: instance };
}

describe("align handles", () => {
	test("taps place A, then B, then move the nearest handle", () => {
		const { state, tool: align } = tool();
		align.onTap(pointer(100, 100));
		align.onTap(pointer(500, 100));
		expect(state.points).toEqual([
			{ x: 100, y: 100 },
			{ x: 500, y: 100 },
		]);
		// 第三次点按挪动离它更近的 B
		align.onTap(pointer(480, 130));
		expect(state.points[0]).toEqual({ x: 100, y: 100 });
		expect(state.points[1]).toEqual({ x: 480, y: 130 });
		expect(state.pair()).toEqual({ a: { x: 100, y: 100 }, b: { x: 480, y: 130 } });
	});

	test("pressing on a handle captures the gesture and dragging moves it", () => {
		const { state, tool: align } = tool();
		state.setPoint(0, { x: 200, y: 200 });
		state.setPoint(1, { x: 600, y: 200 });
		expect(align.onPointerDown(pointer(205, 198))).toBe(true);
		align.onPointerMove(pointer(230, 240));
		expect(state.points[0]).toEqual({ x: 230, y: 240 });
		expect(state.points[1]).toEqual({ x: 600, y: 200 });
		align.onPointerUp();
		// 抬起后再移动不再拖动手柄
		align.onPointerMove(pointer(0, 0));
		expect(state.points[0]).toEqual({ x: 230, y: 240 });
	});

	test("pressing away from handles lets the viewport pan instead", () => {
		const { state, tool: align } = tool();
		state.setPoint(0, { x: 200, y: 200 });
		expect(align.onPointerDown(pointer(400, 400))).toBe(false);
		expect(align.onPointerDown(pointer(200, 200, { button: 2 }))).toBe(false);
		expect(align.onPointerDown(pointer(200, 200, { isPrimary: false }))).toBe(false);
	});

	test("the hit radius is constant in screen pixels, so zooming in makes it finer", () => {
		const near = { x: 210, y: 200 };
		const zoomedOut = tool(0.5);
		zoomedOut.state.setPoint(0, { x: 200, y: 200 });
		expect(zoomedOut.tool.onPointerDown(pointer(near.x, near.y))).toBe(true);
		const zoomedIn = tool(4);
		zoomedIn.state.setPoint(0, { x: 200, y: 200 });
		expect(zoomedIn.tool.onPointerDown(pointer(near.x, near.y))).toBe(false);
	});

	test("activating toggles the mode flag; reset clears both points", () => {
		const { state, tool: align } = tool();
		align.activate();
		expect(state.active).toBe(true);
		state.setPoint(0, { x: 1, y: 1 });
		align.deactivate();
		expect(state.active).toBe(false);
		// 离开对齐模式不丢点
		expect(state.points[0]).toEqual({ x: 1, y: 1 });
		state.reset();
		expect(state.points).toEqual([null, null]);
		expect(state.pair()).toBeNull();
	});

	test("state changes bump the observable version once per change", () => {
		const state = new AlignState();
		const before = state.version;
		state.setActive(true);
		state.setActive(true);
		state.setPoint(1, { x: 3, y: 4 });
		expect(state.version).toBe(before + 2);
		state.reset();
		state.reset();
		expect(state.version).toBe(before + 3);
	});
});

describe("handle helpers", () => {
	test("nearestHandle respects the radius and picks the closer one", () => {
		const points = [
			{ x: 0, y: 0 },
			{ x: 10, y: 0 },
		] as const;
		expect(nearestHandle(points, { x: 3, y: 0 }, 5)).toBe(0);
		expect(nearestHandle(points, { x: 8, y: 0 }, 5)).toBe(1);
		expect(nearestHandle(points, { x: 100, y: 0 }, 5)).toBeNull();
		expect(nearestHandle([null, null], { x: 0, y: 0 }, 5)).toBeNull();
	});

	test("handleForTap fills empty slots first", () => {
		expect(handleForTap([null, null], { x: 0, y: 0 })).toBe(0);
		expect(handleForTap([{ x: 0, y: 0 }, null], { x: 5, y: 5 })).toBe(1);
		expect(
			handleForTap(
				[
					{ x: 0, y: 0 },
					{ x: 100, y: 0 },
				],
				{ x: 90, y: 5 },
			),
		).toBe(1);
	});
});
