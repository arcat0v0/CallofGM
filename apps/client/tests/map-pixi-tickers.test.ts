import { expect, mock, test } from "bun:test";
import { type Application, type EventSystem, EventsTicker, SchedulerSystem, Ticker } from "pixi.js";
import { bindMapTickers } from "../src/features/map/engine/pixi-tickers";
import { RenderScheduler } from "../src/features/map/engine/render-scheduler";

test("地图睡眠时停用自己的 Pixi 监听器，唤醒时恢复事件监听", () => {
	const ticker = new Ticker();
	const events = {} as EventSystem;
	const otherEvents = {} as EventSystem;
	const maintenance = new SchedulerSystem();
	const maintain = mock(() => {});
	const otherUpdate = () => {};
	const originalCount = Ticker.system.count;
	EventsTicker.init(events);
	EventsTicker.domElement = document.createElement("canvas");
	EventsTicker.addTickerListener();
	maintenance.init();
	maintenance.repeat(maintain, 0, false);
	Ticker.system.add(otherUpdate);

	try {
		const scheduler = new RenderScheduler({
			now: () => 0,
			...bindMapTickers({ renderer: { events, scheduler: maintenance }, ticker } as Application),
		});
		expect(Ticker.system.count).toBe(originalCount + 1);
		expect(ticker.count).toBe(1);
		expect(ticker.started).toBe(false);

		scheduler.invalidate();
		expect(Ticker.system.count).toBe(originalCount + 2);
		expect(ticker.started).toBe(true);
		ticker.update(ticker.lastTime + 20);
		expect(maintain).toHaveBeenCalledTimes(1);
		expect(scheduler.frame()).toBe(true);
		expect(scheduler.frame()).toBe(false);
		expect(Ticker.system.count).toBe(originalCount + 1);
		expect(ticker.started).toBe(false);

		scheduler.invalidate();
		EventsTicker.init(otherEvents);
		EventsTicker.addTickerListener();
		scheduler.frame();
		scheduler.frame();
		expect(Ticker.system.count).toBe(originalCount + 2);
		expect(ticker.started).toBe(false);
	} finally {
		ticker.destroy();
		EventsTicker.destroy();
		maintenance.destroy();
		Ticker.system.remove(otherUpdate);
	}
});
