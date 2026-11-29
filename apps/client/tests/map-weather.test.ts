import { describe, expect, test } from "bun:test";
import { defaultMapConfig, RegionData, type MapWeatherConfig, type RegionData as Region } from "@cogm/shared";
import { Container, type Particle, ParticleContainer, type Ticker } from "pixi.js";
import { DisposableBag } from "../src/features/map/engine/emitter";
import type { MapRenderContext, MapViewInfo } from "../src/features/map/engine/layers";
import { qualityProfile } from "../src/features/map/engine/quality";
import { RenderScheduler } from "../src/features/map/engine/render-scheduler";
import { weatherParticleCount } from "../src/features/map/weather/weather-model";
import { WeatherRenderer } from "../src/features/map/weather/weather-renderer";

const rain: MapWeatherConfig = { type: "rain", intensity: 1, windDirection: 0, windSpeed: 0 };

function mountWeather(reducedMotion = false, regions: readonly Region[] = []) {
	const layer = new Container();
	const bag = new DisposableBag();
	const page = new EventTarget();
	const motion = new EventTarget();
	let hidden = false;
	let reduced = reducedMotion;
	const ownerDocument = Object.assign(page, {
		defaultView: { matchMedia: () => motion },
		createElement: () => {
			const canvas = document.createElement("canvas");
			const gradient = { addColorStop: () => {} };
			Object.defineProperty(canvas, "getContext", {
				value: () => ({
					createLinearGradient: () => gradient,
					createRadialGradient: () => gradient,
					fillRect: () => {},
					translate: () => {},
					scale: () => {},
				}),
			});
			return canvas;
		},
	});
	Object.defineProperty(ownerDocument, "hidden", { get: () => hidden });
	Object.defineProperty(motion, "matches", { get: () => reduced });

	const scheduler = new RenderScheduler({
		now: () => 0,
		onWake: () => {},
		onSleep: () => {},
	});
	const listeners = new Set<(ticker: Ticker) => void>();
	const view: MapViewInfo = {
		screen: { width: 1440, height: 900 },
		visible: { x: -150, y: -70, width: 720, height: 450 },
		view: { center: { x: 210, y: 155 }, scale: 2 },
		quality: qualityProfile("high"),
		resolution: 1,
	};
	const engine = {
		canvas: { ownerDocument },
		config: defaultMapConfig({ weather: rain }),
		viewInfo: () => view,
		invalidate: () => scheduler.invalidate(),
		addFrameListener(listener: (ticker: Ticker) => void) {
			const release = scheduler.hold();
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
				release();
			};
		},
	};
	const renderer = new WeatherRenderer();
	renderer.mount({ layer, bag, engine, store: { getDocs: () => regions, subscribe: () => () => {} } } as unknown as MapRenderContext);
	const particleLayer = () => layer.children[0] as ParticleContainer<Particle>;
	return {
		renderer, layer, view, scheduler, listeners, particleLayer,
		tick: () => {
			for (const listener of listeners) listener({ elapsedMS: 16 } as Ticker);
			return scheduler.frame();
		},
		setHidden(value: boolean) {
			hidden = value;
			page.dispatchEvent(new Event("visibilitychange"));
		},
		setReduced(value: boolean) {
			reduced = value;
			motion.dispatchEvent(new Event("change"));
		},
		dispose() {
			bag.dispose();
			renderer.destroy();
		},
	};
}

describe("map weather", () => {
	test("static weather honors suppression regions in scene coordinates", () => {
		const region = RegionData.parse({
			shapes: [{ type: "rect", x: -150, y: -70, width: 720, height: 450 }],
			behaviors: [{ type: "suppressWeather" }],
		});
		const mounted = mountWeather(true, [region]);
		expect(mounted.particleLayer().particleChildren.every(({ alpha }) => alpha === 0)).toBe(true);
		mounted.dispose();
	});

	test("采用画质档粒子预算，按强度和可见尺寸缩放", () => {
		expect(weatherParticleCount(rain, "high", 1440, 900)).toBe(680);
		expect(weatherParticleCount(rain, "medium", 1440, 900)).toBe(340);
		expect(weatherParticleCount(rain, "low", 1440, 900)).toBe(136);
		expect(weatherParticleCount(rain, "low", 390, 844)).toBe(54);
		expect(weatherParticleCount({ ...rain, intensity: 0 }, "high", 1440, 900)).toBe(0);
		expect(weatherParticleCount({ ...rain, type: "none" }, "high", 1440, 900)).toBe(0);
	});

	test("活动天气持续绘制，标签页隐藏及关闭天气释放逐帧申请", () => {
		const mounted = mountWeather();
		expect(mounted.particleLayer().particleChildren).toHaveLength(680);
		expect(mounted.tick()).toBe(true);
		expect(mounted.tick()).toBe(true);
		expect(mounted.listeners.size).toBe(1);

		mounted.setHidden(true);
		expect(mounted.listeners.size).toBe(0);
		expect(mounted.tick()).toBe(true);
		expect(mounted.tick()).toBe(false);
		mounted.setHidden(false);
		expect(mounted.tick()).toBe(true);
		expect(mounted.listeners.size).toBe(1);

		mounted.renderer.onConfigChanged(defaultMapConfig());
		expect(mounted.layer.children).toHaveLength(0);
		expect(mounted.listeners.size).toBe(0);
		expect(mounted.tick()).toBe(true);
		expect(mounted.tick()).toBe(false);
		mounted.dispose();
	});

	test("减少动态效果时保持静态，视口变换与回收符合预期", () => {
		const mounted = mountWeather(true);
		const layer = mounted.particleLayer();
		const first = layer.particleChildren[0]!;
		const initialY = first.y;
		expect(layer.scale.x).toBe(0.5);
		expect(layer.position.x).toBe(-150);
		expect(mounted.tick()).toBe(true);
		expect(mounted.tick()).toBe(false);
		expect(first.y).toBe(initialY);

		mounted.setReduced(false);
		expect(mounted.tick()).toBe(true);
		expect(first.y).not.toBe(initialY);
		mounted.setReduced(true);
		expect(mounted.listeners.size).toBe(0);

		mounted.renderer.onConfigChanged(defaultMapConfig({ weather: { ...rain, type: "fog" } }));
		const fog = mounted.particleLayer();
		const fogTexture = fog.texture;
		expect(layer.destroyed).toBe(true);
		mounted.setReduced(false);
		expect(mounted.listeners.size).toBe(1);
		mounted.dispose();
		mounted.tick();
		expect(fog.destroyed).toBe(true);
		expect(fogTexture?.destroyed).toBe(true);
		expect(mounted.layer.children).toHaveLength(0);
		mounted.setReduced(false);
		mounted.setHidden(false);
		expect(mounted.listeners.size).toBe(0);
		expect(mounted.scheduler.hasWork).toBe(false);
	});
});
