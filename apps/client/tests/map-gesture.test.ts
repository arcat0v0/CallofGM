import { describe, expect, test } from "bun:test";
import { PressGesture, type PressScheduler } from "../src/features/map/engine/gesture";

function fakeScheduler() {
	const timers = new Map<number, { fn: () => void; ms: number }>();
	let next = 1;
	const scheduler: PressScheduler = {
		setTimeout(fn, ms) {
			const id = next++;
			timers.set(id, { fn, ms });
			return id;
		},
		clearTimeout(handle) {
			timers.delete(handle as number);
		},
	};
	return {
		scheduler,
		pending: () => timers.size,
		fire() {
			for (const [id, timer] of [...timers]) {
				timers.delete(id);
				timer.fn();
			}
		},
	};
}

const OPTIONS = { slop: 8, longPressMs: 450, tapMaxMs: 600 };

describe("PressGesture", () => {
	test("a short press without movement is a tap", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		press.down(1, { x: 10, y: 10 }, 0, () => undefined);
		press.move(1, { x: 12, y: 11 });
		expect(press.up(1, 200)).toBe("tap");
		expect(clock.pending()).toBe(0);
	});

	test("moving past the slop turns it into a drag: no tap, no long press", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		let longPressed = 0;
		press.down(1, { x: 0, y: 0 }, 0, () => {
			longPressed += 1;
		});
		press.move(1, { x: 20, y: 0 });
		expect(clock.pending()).toBe(0);
		clock.fire();
		expect(longPressed).toBe(0);
		expect(press.up(1, 100)).toBe("none");
	});

	test("holding still fires one long press and suppresses the tap", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		let longPressed = 0;
		press.down(1, { x: 0, y: 0 }, 0, () => {
			longPressed += 1;
		});
		clock.fire();
		expect(longPressed).toBe(1);
		expect(press.isLongPressed).toBe(true);
		expect(press.up(1, 900)).toBe("none");
	});

	test("a slow release is not a tap", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		press.down(1, { x: 0, y: 0 }, 0, () => undefined);
		expect(press.up(1, 601)).toBe("none");
	});

	test("cancel (second finger) clears the timer and ignores the pointer", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		let longPressed = 0;
		press.down(1, { x: 0, y: 0 }, 0, () => {
			longPressed += 1;
		});
		press.cancel();
		clock.fire();
		expect(longPressed).toBe(0);
		expect(press.pointerId).toBeNull();
		expect(press.up(1, 100)).toBe("none");
	});

	test("events from another pointer do not affect the active press", () => {
		const clock = fakeScheduler();
		const press = new PressGesture(OPTIONS, clock.scheduler);
		press.down(1, { x: 0, y: 0 }, 0, () => undefined);
		press.move(2, { x: 500, y: 500 });
		expect(press.up(2, 100)).toBe("none");
		expect(press.up(1, 100)).toBe("tap");
	});
});
