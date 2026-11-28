import { suppressWeatherAt, type MapConfig, type MapWeatherConfig, type RegionData } from "@cogm/shared";
import {
	Particle,
	ParticleContainer,
	ParticleShader,
	Rectangle,
	Texture,
	type Ticker,
} from "pixi.js";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../engine/layers";
import {
	type ActiveWeather,
	WEATHER_STYLES,
	weatherParticleCount,
	weatherRandom,
	wrapWeatherPosition,
} from "./weather-model";
import { createWeatherTexture } from "./weather-texture";

interface WeatherParticle {
	sprite: Particle;
	speed: number;
	phase: number;
}

/** P4 可在此接入场景坐标的 suppressWeather 区域查询。 */
export type SuppressWeatherAt = (sceneX: number, sceneY: number) => boolean;

export class WeatherRenderer implements MapLayerRenderer {
	private ctx?: MapRenderContext;
	private view?: MapViewInfo;
	private config?: MapWeatherConfig;
	private container?: ParticleContainer;
	private texture?: Texture;
	private type?: ActiveWeather;
	private particles: WeatherParticle[] = [];
	private elapsed = 0;
	private random = weatherRandom(17);
	private stopFrames?: () => void;
	private motion?: MediaQueryList;
	private regions: readonly RegionData[] = [];

	constructor(private readonly suppressWeatherAt?: SuppressWeatherAt) {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const document = ctx.engine.canvas.ownerDocument;
		const motion = document.defaultView?.matchMedia("(prefers-reduced-motion: reduce)");
		this.motion = motion;
		document.addEventListener("visibilitychange", this.syncFrames);
		motion?.addEventListener("change", this.syncFrames);
		ctx.bag.add(() => document.removeEventListener("visibilitychange", this.syncFrames));
		ctx.bag.add(() => motion?.removeEventListener("change", this.syncFrames));
		this.view = ctx.engine.viewInfo();
		this.refreshRegions();
		ctx.bag.add(ctx.store.subscribe((change) => {
			if (change.type === "docs" && change.collection !== "regions") return;
			this.refreshRegions();
			this.advance(0);
		}));
		this.onConfigChanged(ctx.engine.config);
	}

	onConfigChanged({ weather }: MapConfig): void {
		if (
			this.config?.type === weather.type &&
			this.config.intensity === weather.intensity &&
			this.config.windDirection === weather.windDirection &&
			this.config.windSpeed === weather.windSpeed
		) {
			return;
		}
		this.config = weather;
		this.syncParticles();
	}

	onViewChanged(view: MapViewInfo): void {
		const previous = this.view;
		this.view = view;
		if (
			previous?.screen.width !== view.screen.width ||
			previous.screen.height !== view.screen.height ||
			previous.quality.tier !== view.quality.tier
		) {
			this.syncParticles();
			return;
		}
		this.alignToScreen();
		if (this.suppressWeatherAt || this.regions.length) this.advance(0);
	}

	private refreshRegions(): void {
		this.regions = this.ctx?.store.getDocs("regions").filter(({ behaviors }) =>
			behaviors.some(({ type }) => type === "suppressWeather")) ?? [];
	}

	private alignToScreen(): void {
		if (!this.container || !this.view) return;
		// Cancel the parent viewport transform so sizes and speeds stay in CSS pixels.
		const { visible, view } = this.view;
		this.container.position.set(visible.x, visible.y);
		this.container.scale.set(1 / view.scale);
	}

	private syncParticles(): void {
		const { ctx, view, config } = this;
		if (!ctx || !view || !config) return;
		const { width, height } = view.screen;
		const count = weatherParticleCount(config, view.quality.tier, width, height);
		if (!count || config.type === "none") {
			this.clearParticles();
			this.syncFrames();
			return;
		}

		if (this.type !== config.type || !this.container || !this.texture) {
			this.clearParticles();
			this.type = config.type;
			this.texture = createWeatherTexture(config.type, ctx.engine.canvas.ownerDocument);
			this.container = ctx.layer.addChild(new ParticleContainer({
				texture: this.texture,
				// The container owns its shader so it can unbind the texture before destruction.
				shader: new ParticleShader(),
				eventMode: "none",
				dynamicProperties: {
					position: true,
					rotation: config.type === "leaves",
					color: true,
				},
			}));
		}

		this.alignToScreen();
		this.container.boundsArea = new Rectangle(0, 0, width, height);
		if (this.particles.length > count) {
			this.container.removeParticles(count);
			this.particles.length = count;
		}
		const style = WEATHER_STYLES[config.type];
		while (this.particles.length < count) {
			const scale = style.scale * (0.6 + 0.85 * this.random());
			const sprite = new Particle({
				texture: this.texture,
				anchorX: 0.5,
				anchorY: 0.5,
				x: this.random() * width,
				y: this.random() * height,
				scaleX: scale,
				scaleY: scale,
				rotation: config.type === "leaves" ? this.random() * Math.PI * 2 : 0,
				alpha: style.opacity,
			});
			this.container.addParticle(sprite);
			this.particles.push({
				sprite,
				speed: 0.65 + this.random() * 0.7,
				phase: this.random() * 2 * Math.PI,
			});
		}
		this.advance(0);
		if (config.type === "rain") this.container.update();
		this.syncFrames();
	}

	private readonly syncFrames = (): void => {
		const engine = this.ctx?.engine;
		if (
			engine &&
			this.particles.length &&
			!this.motion?.matches &&
			!engine.canvas.ownerDocument.hidden
		) {
			this.stopFrames ??= engine.addFrameListener(this.onFrame);
		} else {
			this.stopFrames?.();
			this.stopFrames = undefined;
		}
		engine?.invalidate();
	};

	private readonly onFrame = (ticker: Ticker): void => {
		this.advance(Math.min(ticker.elapsedMS, 50) / 1000);
	};

	private advance(dt: number): void {
		const { view, config, type, texture } = this;
		if (!view || !config || !type || !texture) return;
		this.elapsed += dt;
		const style = WEATHER_STYLES[type];
		const low = view.quality.tier === "low";
		const radians = config.windDirection * Math.PI / 180;
		const wind = config.windSpeed * (type === "fog" ? 60 : 225);
		const vx = style.drift + Math.cos(radians) * wind;
		const vy = style.fall + Math.sin(radians) * wind;
		const margin = Math.max(texture.width, texture.height) * (type === "fog" ? 1.5 : 1);
		const { width, height } = view.screen;
		const rainAngle = Math.atan2(-vx, vy);
		const flutter = !low && type !== "rain" && type !== "fog";

		const regions = { regions: this.regions };
		const levelId = this.ctx?.store.getLevelId?.() ?? null;
		const elevation = this.ctx?.engine.config.levels.find(({ id }) => id === levelId)?.bottom ?? 0;
		const masked = this.suppressWeatherAt || this.regions.length;
		for (const { sprite, speed, phase } of this.particles) {
			const sway = flutter ? Math.sin(this.elapsed * 1.7 + phase) * style.drift : 0;
			sprite.x = wrapWeatherPosition(sprite.x + (vx * speed + sway) * dt, width, margin);
			sprite.y = wrapWeatherPosition(sprite.y + vy * speed * dt, height, margin);
			if (type === "rain" && dt === 0) sprite.rotation = rainAngle;
			else if (!low && style.spin) sprite.rotation += style.spin * dt * speed;

			if (type === "fireflies" || masked || sprite.alpha === 0) {
				const point = {
					x: view.visible.x + sprite.x / view.view.scale,
					y: view.visible.y + sprite.y / view.view.scale,
				};
				const suppressed = this.suppressWeatherAt?.(point.x, point.y) ||
					(this.regions.length > 0 && suppressWeatherAt(regions, point, elevation));
				const pulse = type === "fireflies" && !low
					? 0.55 + 0.45 * Math.cos(this.elapsed * 2.3 + phase)
					: 1;
				sprite.alpha = suppressed ? 0 : style.opacity * pulse;
			}
		}
	}

	private clearParticles(): void {
		this.container?.removeFromParent();
		this.container?.destroy();
		if (this.texture && this.texture !== Texture.WHITE) this.texture.destroy(true);
		this.container = undefined;
		this.texture = undefined;
		this.type = undefined;
		this.particles = [];
		this.random = weatherRandom(17);
		this.elapsed = 0;
	}

	destroy(): void {
		this.stopFrames?.();
		this.stopFrames = undefined;
		this.clearParticles();
		this.ctx = undefined;
		this.view = undefined;
		this.config = undefined;
		this.motion = undefined;
	}
}
