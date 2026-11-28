import { fogExplorationResolution, type MapConfig } from "@cogm/shared";
import { CanvasSource, Container, Graphics, RenderTexture, Sprite, Texture } from "pixi.js";
import type { Rect } from "../engine/view";
import type { MapLayerRenderer, MapLayerRendererRegistration, MapRenderContext } from "../engine/layers";
import { type LightField } from "../lighting/light-model";
import { ExplorationSync, type ExplorationBinding } from "./exploration-sync";
import type { ExplorationBitmap } from "./exploration-bitmap";
import { TokenVisionCache, visionPerspective, type VisionSource } from "./vision-model";

const MASKED = ["tilesBelow", "drawings", "templates", "tokens", "tilesOverhead", "notes"] as const;
const MASK_SCALE = { high: 1, medium: 0.5, low: 0.25 } as const;

class VisionRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly cache = new TokenVisionCache();
	private readonly mask = new Sprite();
	private readonly fog = new Sprite();
	private exploredTexture?: RenderTexture;
	private exploredBounds?: Rect;
	private exploredSceneSize?: { width: number; height: number };
	private readonly bitmapCanvas = document.createElement("canvas");
	private maskTexture: RenderTexture | undefined;
	private fogTexture: RenderTexture | undefined;
	private coverageTexture: RenderTexture | undefined;
	private coverageField: LightField | undefined;
	private lightField: LightField | undefined;
	private exploration: ExplorationSync | undefined;
	private explorationKey = "";
	private seedPending = true;
	private sources: readonly VisionSource[] | null = null;
	private config: MapConfig | undefined;
	private scheduled = false;
	private dirtyFog = true;
	private masked = false;
	private destroyed = false;

	constructor(private readonly binding?: ExplorationBinding) {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const { engine, store, bag } = ctx;
		this.fog.visible = false;
		this.mask.renderable = false;
		this.fog.eventMode = this.mask.eventMode = "none";
		ctx.layer.addChild(this.fog, this.mask);
		bag.add(store.subscribe((change) => {
			if (change.type !== "docs" || change.collection === "walls" || change.collection === "tokens" || change.collection === "lights") {
				if (change.type === "reset") this.stopExploration();
				this.schedule();
			}
		}));
		bag.add(engine.events.on("selection", () => this.schedule()));
		bag.add(engine.events.on("vision-perspective", () => this.schedule()));
		if (this.binding) bag.add(this.binding.subscribeReset((sceneId) => {
			if (sceneId === store.getSceneId()) this.exploration?.reset();
		}));
		const flush = () => this.exploration?.checkpoint();
		const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
		window.addEventListener("pagehide", flush);
		document.addEventListener("visibilitychange", onVisibility);
		bag.add(() => {
			window.removeEventListener("pagehide", flush);
			document.removeEventListener("visibilitychange", onVisibility);
		});
		this.schedule();
	}

	onConfigChanged(): void { this.schedule(); }

	private schedule(): void {
		if (this.scheduled || this.destroyed) return;
		this.scheduled = true;
		this.ctx.engine.nextFrame(() => {
			this.scheduled = false;
			if (!this.destroyed) this.rebuild();
		});
	}

	private syncExploration(): void {
		const { engine, store } = this.ctx;
		const sceneId = store.getSceneId();
		const config = engine.config;
		const identity = sceneId ? this.binding?.identity(sceneId) ?? null : null;
		const { width, height } = fogExplorationResolution(config);
		const key = config.tokenVision && config.fogExploration && !store.permissions.isGm && sceneId
			? JSON.stringify([sceneId, identity, width, height, engine.sceneSize])
			: "";
		if (key === this.explorationKey) return;
		this.stopExploration();
		if (key) {
			this.explorationKey = key;
			this.exploration = new ExplorationSync(config, identity, (reason) => {
				if (reason === "reset") this.clearExplored();
				this.seedPending = true;
				this.dirtyFog = true;
				this.schedule();
			}, undefined, undefined, (bitmap) => this.sampleExploration(bitmap));
		}
	}

	private stopExploration(): void {
		this.exploration?.dispose();
		this.exploration = undefined;
		this.explorationKey = "";
		this.clearExplored();
		this.seedPending = true;
		this.dirtyFog = true;
	}

	private rebuild(): void {
		const { engine, store } = this.ctx;
		const config = engine.config;
		this.syncExploration();
		const tokens = store.getDocs("tokens");
		const permissions = store.permissions;
		const viewAs = engine.getVisionPerspective();
		if (viewAs !== null && !tokens.some(({ id }) => id === viewAs)) {
			engine.setVisionPerspective(null);
		}
		const perspective = config.tokenVision
			? visionPerspective(tokens, engine.getSelection(), (token) => permissions.ownsToken(token), permissions.isGm, viewAs)
			: null;
		if (perspective === null) {
			if (this.masked) {
				this.setMasks(false);
				this.fog.visible = false;
				this.mask.texture = this.fog.texture = Texture.EMPTY;
				this.maskTexture?.destroy(true);
				this.fogTexture?.destroy(true);
				this.coverageTexture?.destroy(true);
				this.maskTexture = this.fogTexture = this.coverageTexture = undefined;
				this.coverageField = undefined;
				this.sources = null;
				engine.setVisibleVision(null);
			}
			return;
		}
		this.cache.configure(config, store.getDocs("walls"));
		this.cache.prune(tokens);
		const sources = perspective.flatMap((token) => {
			const source = this.cache.get(token);
			return source ? [source] : [];
		});
		const field = engine.getLightField();
		const lightsChanged = field !== this.lightField;
		this.lightField = field;
		const changed = !this.masked || (lightsChanged && sources.some((source) => source.litOnly)) || this.config !== config || sources.length !== this.sources?.length ||
			sources.some((source, index) => source !== this.sources?.[index]);
		const previousConfig = this.config;
		this.sources = sources;
		this.config = config;

		if (changed || this.dirtyFog) {
			this.drawTextures(sources, field, changed, this.dirtyFog || config !== previousConfig);
			this.dirtyFog = false;
		}
		if (!this.masked) this.setMasks(true);
		if (changed) engine.setVisibleVision(sources);
	}

	private setMasks(enabled: boolean): void {
		this.masked = enabled;
		for (const id of MASKED) this.ctx.engine.layer(id).mask = enabled ? this.mask : null;
	}

	private drawTextures(sources: readonly VisionSource[], field: LightField, drawMask: boolean, drawExplored: boolean): void {
		const { engine } = this.ctx;
		const { x, y, width, height } = engine.canvasBounds;
		const fullScale = Math.min(1, Math.min(engine.maxTextureSize, 4096) / Math.max(width, height));
		const tier = engine.profile.tier;
		const scale = fullScale * MASK_SCALE[tier];
		const textureWidth = Math.max(1, Math.floor(width * scale));
		const textureHeight = Math.max(1, Math.floor(height * scale));
		const sx = textureWidth / width;
		const sy = textureHeight / height;
		const renderer = engine.pixi.app.renderer;
		const stage = new Container();
		const allocate = (previous: RenderTexture | undefined) => {
			if (previous?.width === textureWidth && previous.height === textureHeight) return previous;
			previous?.destroy(true);
			return RenderTexture.create({
				width: textureWidth,
				height: textureHeight,
				antialias: tier === "high" && Math.max(textureWidth, textureHeight) <= 2048,
				scaleMode: tier === "low" ? "nearest" : "linear",
			});
		};
		if (drawMask) {
			const paint = (graphics: Graphics, flat: readonly number[]) => {
				if (flat.length < 6) return;
				graphics.poly(flat.map((value, i) => i % 2 === 0 ? (value - x) * sx : (value - y) * sy), true).fill(0xffffff);
			};
			const personal = new Graphics();
			const litOnly = new Graphics();
			for (const source of sources) paint(source.litOnly ? litOnly : personal, source.flat);
			stage.addChild(personal);
			if (sources.some((source) => source.litOnly) && (field.global || field.positive.length > 0)) {
				if (field.global && field.negative.length === 0) stage.addChild(litOnly);
				else {
					if (this.coverageField !== field || this.coverageTexture?.width !== textureWidth ||
						this.coverageTexture.height !== textureHeight) {
						this.coverageTexture = allocate(this.coverageTexture);
						const coverage = new Container();
						const light = new Graphics();
						if (field.global) light.rect(0, 0, textureWidth, textureHeight).fill(0xffffff);
						else for (const source of field.positive) paint(light, source.flat);
						const dark = new Graphics();
						dark.blendMode = "erase";
						for (const source of field.negative) paint(dark, source.flat);
						coverage.addChild(light, dark);
						renderer.render({ container: coverage, target: this.coverageTexture, clear: true, clearColor: [0, 0, 0, 0] });
						coverage.destroy({ children: true });
						this.coverageField = field;
					}
					const lighting = new Sprite(this.coverageTexture);
					stage.addChild(litOnly, lighting);
					litOnly.mask = lighting;
				}
			}
			this.maskTexture = allocate(this.maskTexture);
			renderer.render({ container: stage, target: this.maskTexture, clear: true, clearColor: [0, 0, 0, 0] });
			this.mask.texture = this.maskTexture;
			this.mask.position.set(x, y);
			this.mask.width = width;
			this.mask.height = height;
			litOnly.mask = null;
			litOnly.destroy();
			for (const child of stage.removeChildren()) child.destroy();
		}

		this.fogTexture = allocate(this.fogTexture);
		const { config } = engine;
		if (this.exploration) {
			const previous = this.exploredTexture;
			const before = this.exploredBounds;
			if (!previous || !before || previous.width !== textureWidth || previous.height !== textureHeight ||
				before.x !== x || before.y !== y || before.width !== width || before.height !== height) {
				this.exploredTexture = RenderTexture.create({ width: textureWidth, height: textureHeight,
					scaleMode: tier === "low" ? "nearest" : "linear" });
				this.exploredBounds = engine.canvasBounds;
				this.exploredSceneSize = engine.sceneSize;
				if (previous && before) {
					const old = new Sprite(previous);
					old.position.set((before.x - x) * sx, (before.y - y) * sy);
					old.width = before.width * sx;
					old.height = before.height * sy;
					renderer.render({ container: old, target: this.exploredTexture, clear: true });
					old.destroy();
					previous.destroy(true);
				}
			}
			if (this.seedPending) this.seedExploration(sx, sy);
			if (drawMask || drawExplored) {
				const visible = new Sprite(this.maskTexture);
				renderer.render({ container: visible, target: this.exploredTexture, clear: false });
				visible.destroy();
				if (sources.length) this.exploration.markDirty();
			}
		}
		stage.addChild(new Graphics().rect(0, 0, textureWidth, textureHeight).fill(config.fogColors.unexplored));
		if (this.exploredTexture) {
			const erase = new Sprite(this.exploredTexture);
			erase.blendMode = "erase";
			const dim = new Sprite(this.exploredTexture);
			dim.tint = config.fogColors.explored;
			dim.alpha = 0.65;
			stage.addChild(erase, dim);
		}
		const visible = new Sprite(this.maskTexture);
		visible.blendMode = "erase";
		stage.addChild(visible);

		renderer.render({ container: stage, target: this.fogTexture, clear: true, clearColor: [0, 0, 0, 0] });
		stage.destroy({ children: true });
		this.fog.texture = this.fogTexture;
		this.fog.position.set(x, y);
		this.fog.width = width;
		this.fog.height = height;
		this.fog.visible = true;
	}

	private clearExplored(): void {
		this.exploredTexture?.destroy(true);
		this.exploredTexture = undefined;
		this.exploredBounds = this.exploredSceneSize = undefined;
	}

	// Feather only the persisted RLE seed. Live polygons already carry the vision mask edge.
	private seedExploration(sx: number, sy: number): void {
		this.seedPending = false;
		const bitmap = this.exploration!.bitmap;
		if (!bitmap.cells.some(Boolean)) return;
		const { engine } = this.ctx;
		const canvas = this.bitmapCanvas;
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		const image = ctx.createImageData(bitmap.width, bitmap.height);
		for (let index = 0; index < bitmap.cells.length; index++) {
			image.data.fill(255, index * 4, index * 4 + 3);
			image.data[index * 4 + 3] = bitmap.cells[index] ? 255 : 0;
		}
		ctx.putImageData(image, 0, 0);
		const feather = engine.profile.tier !== "low";
		const seed = document.createElement("canvas");
		seed.width = Math.max(1, Math.ceil(engine.sceneSize.width * sx));
		seed.height = Math.max(1, Math.ceil(engine.sceneSize.height * sy));
		const painter = seed.getContext("2d")!;
		painter.imageSmoothingEnabled = feather;
		if (feather) painter.filter = `blur(${1.5 * Math.max(seed.width / bitmap.width, seed.height / bitmap.height)}px)`;
		painter.drawImage(canvas, 0, 0, seed.width, seed.height);
		const sprite = new Sprite(new Texture({ source: new CanvasSource({ resource: seed }) }));
		sprite.position.set(-engine.canvasBounds.x * sx, -engine.canvasBounds.y * sy);
		engine.pixi.app.renderer.render({ container: sprite, target: this.exploredTexture, clear: false });
		sprite.destroy({ texture: true, textureSource: true });
	}

	// Read back only the small persistence target. The local mask keeps its original resolution.
	private sampleExploration(bitmap: ExplorationBitmap): void {
		const texture = this.exploredTexture;
		const bounds = this.exploredBounds;
		const sceneSize = this.exploredSceneSize;
		if (!texture || !bounds || !sceneSize) return;
		const { engine } = this.ctx;
		const sx = texture.width / bounds.width;
		const sy = texture.height / bounds.height;
		const sample = RenderTexture.create({ width: bitmap.width, height: bitmap.height });
		const sprite = new Sprite(texture);
		sprite.scale.set(bitmap.width / (sceneSize.width * sx), bitmap.height / (sceneSize.height * sy));
		sprite.position.set(bounds.x * sx * sprite.scale.x, bounds.y * sy * sprite.scale.y);
		const renderer = engine.pixi.app.renderer;
		renderer.render({ container: sprite, target: sample, clear: true });
		const { pixels } = renderer.extract.pixels(sample);
		for (let index = 0; index < bitmap.cells.length; index++) {
			if (pixels[index * 4 + 3]! > 127) bitmap.cells[index] = 1;
		}
		sprite.destroy();
		sample.destroy(true);
	}

	destroy(): void {
		this.destroyed = true;
		this.stopExploration();
		if (this.masked) this.setMasks(false);
		this.mask.destroy();
		this.fog.destroy();
		this.maskTexture?.destroy(true);
		this.fogTexture?.destroy(true);
		this.coverageTexture?.destroy(true);
	}
}

export function visionRenderer(binding?: ExplorationBinding): MapLayerRendererRegistration {
	return { id: "token-vision", layer: "vision", create: () => new VisionRenderer(binding) };
}
