import { type Application, EventsTicker, Ticker } from "pixi.js";

/** 只调度这个地图实例的 Pixi 监听器，其他渲染器仍可使用系统 ticker。 */
export function bindMapTickers({ renderer, ticker }: Application) {
	const events = renderer.events;
	const maintenance = renderer.scheduler;
	// Pixi 8.22 没有为 SchedulerSystem 提供 ticker 选项。资源维护保留原回调，
	// 在地图重新绘制时按墙钟时间追补，避免静止场景每帧检查 GC。
	const update = Reflect.get(maintenance, "_update");
	if (typeof update === "function") {
		Ticker.system.remove(update, maintenance);
		ticker.add(update, maintenance);
	}

	function stop() {
		// EventsTicker 是全局单例，可能已经由其他画布接管。
		if (EventsTicker.events === events) {
			EventsTicker.removeTickerListener();
		}
		ticker.stop();
	}

	stop();
	return {
		onWake() {
			if (EventsTicker.events === events) {
				EventsTicker.addTickerListener();
			}
			ticker.start();
		},
		onSleep: stop,
	};
}
