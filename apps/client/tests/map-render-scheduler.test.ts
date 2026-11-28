import { describe, expect, test } from "bun:test";
import { RenderScheduler } from "../src/features/map/engine/render-scheduler";

function setup() {
	let time = 1000;
	const calls = { wake: 0, sleep: 0 };
	const scheduler = new RenderScheduler({
		now: () => time,
		onWake: () => {
			calls.wake += 1;
		},
		onSleep: () => {
			calls.sleep += 1;
		},
	});
	return {
		scheduler,
		calls,
		advance: (ms: number) => {
			time += ms;
		},
	};
}

describe("RenderScheduler", () => {
	test("starts asleep and does not render without a request", () => {
		const { scheduler, calls } = setup();
		expect(scheduler.isAwake).toBe(false);
		expect(scheduler.hasWork).toBe(false);
		// 即使有人单独把 ticker 跑起来，空转的一帧也不渲染，并通知引擎重新停下 ticker
		expect(scheduler.frame()).toBe(false);
		expect(calls.sleep).toBe(1);
		expect(scheduler.isAwake).toBe(false);
	});

	test("invalidate wakes once and renders exactly one frame", () => {
		const { scheduler, calls } = setup();
		scheduler.invalidate();
		scheduler.invalidate();
		scheduler.invalidate();
		expect(calls.wake).toBe(1);
		expect(scheduler.isAwake).toBe(true);
		expect(scheduler.frame()).toBe(true);
		// 下一帧没有新变化：不渲染，进入睡眠
		expect(scheduler.frame()).toBe(false);
		expect(calls.sleep).toBe(1);
		expect(scheduler.isAwake).toBe(false);
		expect(scheduler.renderedFrames).toBe(1);
	});

	test("invalidate during the idle frame keeps rendering instead of sleeping", () => {
		const { scheduler, calls } = setup();
		scheduler.invalidate();
		expect(scheduler.frame()).toBe(true);
		scheduler.invalidate();
		expect(scheduler.frame()).toBe(true);
		expect(calls.sleep).toBe(0);
		expect(scheduler.frame()).toBe(false);
		expect(calls.sleep).toBe(1);
	});

	test("a later request wakes the scheduler again after it slept", () => {
		const { scheduler, calls } = setup();
		scheduler.invalidate();
		scheduler.frame();
		scheduler.frame();
		expect(calls.wake).toBe(1);
		expect(calls.sleep).toBe(1);
		scheduler.invalidate();
		expect(calls.wake).toBe(2);
		expect(scheduler.frame()).toBe(true);
	});

	test("animateFor renders every frame until the window passes", () => {
		const { scheduler, calls, advance } = setup();
		scheduler.animateFor(200);
		expect(scheduler.frame()).toBe(true);
		advance(100);
		expect(scheduler.frame()).toBe(true);
		advance(99);
		expect(scheduler.frame()).toBe(true);
		advance(2);
		// 窗口刚过：没有脏标记，进入睡眠
		expect(scheduler.frame()).toBe(false);
		expect(calls.sleep).toBe(1);
	});

	test("animateFor extends but never shortens an existing window", () => {
		const { scheduler, advance } = setup();
		scheduler.animateFor(500);
		scheduler.animateFor(50);
		scheduler.frame();
		advance(300);
		expect(scheduler.frame()).toBe(true);
		advance(250);
		expect(scheduler.frame()).toBe(false);
	});

	test("hold keeps rendering until released, then paints one last frame", () => {
		const { scheduler, calls, advance } = setup();
		const release = scheduler.hold();
		for (let i = 0; i < 20; i++) {
			advance(16);
			expect(scheduler.frame()).toBe(true);
		}
		expect(calls.sleep).toBe(0);
		release();
		expect(scheduler.frame()).toBe(true);
		expect(scheduler.frame()).toBe(false);
		expect(calls.sleep).toBe(1);
	});

	test("hold releases are idempotent and holds stack", () => {
		const { scheduler } = setup();
		const a = scheduler.hold();
		const b = scheduler.hold();
		a();
		a();
		scheduler.frame();
		expect(scheduler.frame()).toBe(true);
		b();
		scheduler.frame();
		expect(scheduler.frame()).toBe(false);
	});

	test("an externally started ticker is adopted and put back to sleep", () => {
		const { scheduler, calls } = setup();
		expect(scheduler.frame()).toBe(false);
		scheduler.invalidate();
		expect(calls.wake).toBe(1);
		expect(scheduler.frame()).toBe(true);
	});

	test("dispose stops all activity", () => {
		const { scheduler, calls } = setup();
		scheduler.hold();
		scheduler.dispose();
		scheduler.invalidate();
		scheduler.animateFor(1000);
		expect(calls.wake).toBe(1);
		expect(scheduler.frame()).toBe(false);
		expect(scheduler.isAwake).toBe(false);
	});
});
