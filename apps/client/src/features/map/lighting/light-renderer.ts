import { Container, Graphics, RenderTexture, Texture } from "pixi.js";
import type { MapLayerRenderer, MapLayerRendererRegistration, MapRenderContext, MapViewInfo } from "../engine/layers";
import type { Rect } from "../engine/view";
import { pointInPolygon } from "../geometry";
import type { VisionSource } from "../vision/vision-model";
import {
	animationEnabled, boundsOverlap, LIGHT_QUALITY, LightAnimationHold, type LightField, type LightSource,
} from "./light-model";
import { destroyLightMesh, makeCompositeMesh, makeLightMesh, type LightingMesh } from "./light-shaders";

function intersectsSight(light: LightSource, vision: Pick<VisionSource, "points" | "flat">): boolean {
	const { x, y, width, height } = light.bounds;
	const vertices = vision.points.filter((point) => point.x >= x && point.x <= x + width &&
		point.y >= y && point.y <= y + height);
	if (pointInPolygon(light.origin, vision.flat) || vertices.some((point) => pointInPolygon(point, light.flat)) ||
		light.points.some((point) => pointInPolygon(point, vision.flat))) return true;
	// Crossing wedges can overlap without containing each other's vertices.
	for (let i = 0; i < vision.points.length; i++) {
		const a = vision.points[i]!;
		const b = vision.points[(i + 1) % vision.points.length]!;
		if (Math.max(a.x, b.x) < x || Math.min(a.x, b.x) > x + width ||
			Math.max(a.y, b.y) < y || Math.min(a.y, b.y) > y + height) continue;
		for (let j = 0; j < light.points.length; j++) {
			const c = light.points[j]!;
			const d = light.points[(j + 1) % light.points.length]!;
			const cross = (p: typeof a, q: typeof a, r: typeof a) =>
				(q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
			if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
		}
	}
	return false;
}

class LightLayerRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly positive = new Container();
	private readonly negative = new Container();
	private readonly emitters = new Map<LightSource, ReturnType<typeof makeLightMesh>>();
	private positiveTexture: RenderTexture | undefined;
	private negativeTexture: RenderTexture | undefined;
	private perceptionTexture?: RenderTexture;
	private perceptionSources?: readonly VisionSource[] | null;
	private composite: LightingMesh | undefined;
	private field: LightField | undefined;
	private bounds: Rect | undefined;
	private view: Rect | undefined;
	private visibleAnimations: LightSource[] = [];
	private readonly animated = new Set<LightSource>();
	private hold!: LightAnimationHold;
	private reduced!: MediaQueryList;
	private queued = false;
	private dead = false;
	private lastFrame = -Infinity;
	private animationDirty = false;

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		this.reduced = matchMedia("(prefers-reduced-motion: reduce)");
		this.hold = new LightAnimationHold(() => ctx.engine.addFrameListener(() => {
			const now = performance.now();
			const interval = ctx.engine.profile.tier === "medium" ? 31 : 0;
			if (now - this.lastFrame >= interval) this.draw(now);
		}));
		const motionChanged = () => { this.updateAnimation(); this.schedule(); };
		this.reduced.addEventListener("change", motionChanged);
		document.addEventListener("visibilitychange", motionChanged);
		ctx.bag.add(() => {
			this.reduced.removeEventListener("change", motionChanged);
			document.removeEventListener("visibilitychange", motionChanged);
		});
		ctx.bag.add(ctx.store.subscribe((change) => {
			if (change.type !== "docs" || ["walls", "tokens", "lights"].includes(change.collection)) this.schedule();
		}));
		ctx.bag.add(ctx.engine.events.on("vision", () => {
			this.selectAnimations();
			this.updateAnimation();
			this.schedule();
		}));
		ctx.bag.add(ctx.engine.events.on("layers", () => this.updateAnimation()));
		this.schedule();
	}

	onViewChanged(view: MapViewInfo): void {
		this.view = view.visible;
		this.updateAnimation();
	}

	onConfigChanged(): void { this.schedule(); }

	private schedule(): void {
		if (this.queued || this.dead) return;
		this.queued = true;
		this.ctx.engine.nextFrame(() => {
			this.queued = false;
			if (!this.dead) this.rebuild();
		});
	}

	private selectAnimations(): void {
		const sources = this.ctx.engine.getVisibleVision();
		const field = this.field;
		this.visibleAnimations = field ? [...field.positive, ...field.negative].filter((light) =>
			light.animation && light.speed && light.intensity &&
			(sources === null || sources.some((vision) => intersectsSight(light, vision) && (
				!vision.litOnly || !light.negative || field.global ||
				field.positive.some((source) => boundsOverlap(light.bounds, source.bounds) && intersectsSight(light, source))
			))),
		) : [];
	}

	private updateAnimation(): void {
		if (this.dead) return;
		const tier = this.ctx.engine.profile.tier;
		const enabled = this.ctx.layer.visible &&
			animationEnabled(tier, document.visibilityState === "visible", this.reduced.matches);
		const next = enabled ? this.visibleAnimations.filter((light) => !this.view || boundsOverlap(light.bounds, this.view)) : [];
		if (next.length !== this.animated.size || next.some((light) => !this.animated.has(light))) {
			this.animated.clear();
			for (const light of next) this.animated.add(light);
			this.lastFrame = -Infinity;
			this.animationDirty = true;
			this.schedule();
		}
		this.hold.setActive(this.animated.size > 0);
	}

	private rebuild(): void {
		const { engine } = this.ctx;
		const field = engine.getLightField();
		const bounds = engine.canvasBounds;
		const resized = !this.bounds || Object.keys(bounds).some((key) =>
			bounds[key as keyof Rect] !== this.bounds![key as keyof Rect]);
		this.bounds = bounds;
		const changed = this.field !== field || resized;
		if (changed) {
			this.field = field;
			const sources = new Set([...field.positive, ...field.negative]);
			for (const [source, emitter] of this.emitters) if (!sources.has(source)) {
				destroyLightMesh(emitter.mesh);
				this.emitters.delete(source);
			}
			for (const source of sources) if (!this.emitters.has(source)) {
				if (source.points.length < 3) continue;
				const emitter = makeLightMesh(source);
				this.emitters.set(source, emitter);
				(source.negative ? this.negative : this.positive).addChild(emitter.mesh);
			}
			if (!this.composite || resized) {
				if (this.composite) destroyLightMesh(this.composite);
				this.composite = makeCompositeMesh(bounds);
				this.ctx.layer.addChild(this.composite);
			}
			this.composite.visible = sources.size > 0 || field.ambient < 1;
			this.composite.shader!.resources.sceneParams.uniforms.uAmbient = field.ambient;
			this.configureTargets(bounds);
			this.selectAnimations();
			this.updateAnimation();
		}
		if (this.composite && (changed || this.perceptionSources !== engine.getVisibleVision())) this.configurePerception(bounds);
		if (this.composite?.visible && (changed || this.animationDirty)) this.draw(performance.now(), changed);
	}

	private configurePerception({ x, y, width, height }: Rect): void {
		const { engine } = this.ctx;
		const visible = engine.getVisibleVision();
		this.perceptionSources = visible;
		const sources = (visible ?? []).filter(({ mode }) => mode?.lighting);
		this.composite!.shader!.resources.uPerception = Texture.EMPTY.source;
		this.perceptionTexture?.destroy(true);
		this.perceptionTexture = undefined;
		if (!sources.length) return;
		const scale = Math.min(LIGHT_QUALITY[engine.profile.tier].scale,
			Math.min(engine.maxTextureSize, 4096) / Math.max(width, height));
		const w = Math.max(1, Math.floor(width * scale));
		const h = Math.max(1, Math.floor(height * scale));
		const mask = new Graphics();
		for (const source of sources) {
			if (source.points.length < 3) continue;
			mask.poly(source.points.flatMap((point) => [(point.x - x) * w / width, (point.y - y) * h / height]), true)
				.fill(source.mode?.lighting === "pierce" ? 0x00ff00 : 0xff0000);
		}
		const texture = RenderTexture.create({ width: w, height: h });
		engine.pixi.app.renderer.render({ container: mask, target: texture, clear: true, clearColor: [0, 0, 0, 0] });
		mask.destroy();
		this.perceptionTexture = texture;
		this.composite!.shader!.resources.uPerception = texture.source;
	}

	private configureTargets({ x, y, width, height }: Rect): void {
		const { engine } = this.ctx;
		const full = Math.min(1, Math.min(engine.maxTextureSize, 4096) / Math.max(width, height));
		const scale = full * LIGHT_QUALITY[engine.profile.tier].scale;
		const w = Math.max(1, Math.floor(width * scale));
		const h = Math.max(1, Math.floor(height * scale));
		const resources = this.composite!.shader!.resources;
		resources.uPositive = Texture.EMPTY.source;
		resources.uNegative = Texture.EMPTY.source;
		const allocate = (target: RenderTexture | undefined, stage: Container) => {
			if (!stage.children.length) { target?.destroy(true); return undefined; }
			if (target?.width !== w || target.height !== h) {
				target?.destroy(true);
				target = RenderTexture.create({ width: w, height: h, scaleMode: "linear" });
			}
			stage.position.set(-x * w / width, -y * h / height);
			stage.scale.set(w / width, h / height);
			return target;
		};
		this.positiveTexture = allocate(this.positiveTexture, this.positive);
		this.negativeTexture = allocate(this.negativeTexture, this.negative);
		resources.uPositive = (this.positiveTexture ?? Texture.EMPTY).source;
		resources.uNegative = (this.negativeTexture ?? Texture.EMPTY).source;
	}

	private draw(now: number, force = false): void {
		const { engine } = this.ctx;
		const quality = LIGHT_QUALITY[engine.profile.tier];
		const renderer = engine.pixi.app.renderer;
		const dirty = [false, false];
		for (const [source, { params }] of this.emitters) {
			const animation = this.animated.has(source) ? quality.animation : 0;
			if (animation || params.uMotion[2] !== animation) dirty[source.negative ? 1 : 0] = true;
			params.uMotion[0] = animation ? now / 1000 : 0;
			params.uMotion[2] = animation;
		}
		const render = (container: Container, target: RenderTexture | undefined, changed: boolean) => {
			if (target && (force || changed)) {
				renderer.render({ container, target, clear: true, clearColor: [0, 0, 0, 0] });
			}
		};
		render(this.positive, this.positiveTexture, dirty[0]!);
		render(this.negative, this.negativeTexture, dirty[1]!);
		this.lastFrame = now;
		this.animationDirty = false;
	}

	destroy(): void {
		this.dead = true;
		this.hold.setActive(false);
		for (const { mesh } of this.emitters.values()) destroyLightMesh(mesh);
		this.emitters.clear();
		this.positive.destroy();
		this.negative.destroy();
		if (this.composite) {
			this.composite.shader!.resources.uPositive = Texture.EMPTY.source;
			this.composite.shader!.resources.uNegative = Texture.EMPTY.source;
			this.composite.shader!.resources.uPerception = Texture.EMPTY.source;
			destroyLightMesh(this.composite);
		}
		this.positiveTexture?.destroy(true);
		this.negativeTexture?.destroy(true);
		this.perceptionTexture?.destroy(true);
	}
}

export const lightingRenderer: MapLayerRendererRegistration = {
	id: "map-lighting", layer: "lighting", create: () => new LightLayerRenderer(),
};
