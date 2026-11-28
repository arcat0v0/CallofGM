import { fogExplorationResolution, type MapConfig } from "@cogm/shared";
import { CanvasSource, Container, Graphics, RenderTexture, Sprite, Texture } from "pixi.js";
import type { MapLayerRenderer, MapLayerRendererRegistration, MapRenderContext } from "../engine/layers";
import { illuminated, type LightField } from "../lighting/light-model";
import { ExplorationSync, type ExplorationBinding } from "./exploration-sync";
import { exploredCoverage } from "./exploration-feather";
import { TokenVisionCache, visionPerspective, type VisionSource } from "./vision-model";

const MASKED = ["tilesBelow", "drawings", "templates", "tokens", "tilesOverhead", "notes"] as const;
const MASK_SCALE = { high: 1, medium: 0.5, low: 0.25 } as const;

class VisionRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly cache = new TokenVisionCache();
	private readonly mask = new Sprite();
	private readonly fog = new Sprite();
	private readonly explored = new Sprite();
	private readonly bitmapCanvas = document.createElement("canvas");
	private maskTexture: RenderTexture | undefined;
	private fogTexture: RenderTexture | undefined;
	private coverageTexture: RenderTexture | undefined;
	private coverageField: LightField | undefined;
	private lightField: LightField | undefined;
	private exploration: ExplorationSync | undefined;
	private explorationKey = "";
	private painted = new WeakSet<VisionSource>();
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
			this.exploration = new ExplorationSync(config, identity, () => {
				this.painted = new WeakSet();
				this.dirtyFog = true;
				this.schedule();
			});
		}
	}

	private stopExploration(): void {
		this.exploration?.dispose();
		this.exploration = undefined;
		this.explorationKey = "";
		this.painted = new WeakSet();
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

		if (this.exploration) {
			const fresh = sources.filter((source) => !this.painted.has(source) || (lightsChanged && source.litOnly));
			const personal = fresh.filter((source) => !source.litOnly);
			const litOnly = fresh.filter((source) => source.litOnly);
			const bitmap = this.exploration.bitmap;
			const expanded = bitmap.accumulate(personal.map(({ points }) => points), engine.sceneSize);
			const lit = (field.global || field.positive.length > 0) && bitmap.accumulate(
				litOnly.map(({ points }) => points), engine.sceneSize, (point) => illuminated(field, point),
			);
			if (expanded || lit) {
				this.dirtyFog = true;
				this.exploration.markDirty();
			}
			for (const source of fresh) this.painted.add(source);
		}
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
		const { config, sceneSize } = engine;
		const base = new Graphics().rect(0, 0, textureWidth, textureHeight).fill(config.fogColors.unexplored);
		stage.addChild(base);
		let hole: Graphics | undefined;
		if (this.exploration && (drawExplored || this.explored.texture === Texture.EMPTY ? this.drawExploredBitmap() : true)) {
			hole = new Graphics().rect(-x * sx, -y * sy, sceneSize.width * sx, sceneSize.height * sy).fill(0xffffff);
			hole.blendMode = "erase";
			this.explored.position.set(-x * sx, -y * sy);
			this.explored.width = sceneSize.width * sx;
			this.explored.height = sceneSize.height * sy;
			stage.addChild(hole, this.explored);
		}
		const visible = new Sprite(this.maskTexture);
		visible.blendMode = "erase";
		stage.addChild(visible);

		renderer.render({ container: stage, target: this.fogTexture, clear: true, clearColor: [0, 0, 0, 0] });
		if (this.explored.parent === stage) stage.removeChild(this.explored);
		stage.destroy({ children: true });
		this.fog.texture = this.fogTexture;
		this.fog.position.set(x, y);
		this.fog.width = width;
		this.fog.height = height;
		this.fog.visible = true;
	}

	private drawExploredBitmap(): boolean {
		const { bitmap } = this.exploration!;
		const canvas = this.bitmapCanvas;
		if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
		if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) return false;
		const image = ctx.createImageData(bitmap.width, bitmap.height);
		const color = (value: string) => Number.parseInt(value.slice(1), 16);
		const explored = color(this.ctx.engine.config.fogColors.explored);
		const hidden = color(this.ctx.engine.config.fogColors.unexplored);
		const feather = this.ctx.engine.profile.tier !== "low";
		for (let index = 0; index < bitmap.cells.length; index++) {
			const amount = exploredCoverage(bitmap.cells, bitmap.width, bitmap.height, index, feather);
			const offset = index * 4;
			for (let channel = 0; channel < 3; channel++) {
				const shift = (2 - channel) * 8;
				image.data[offset + channel] = ((hidden >> shift) & 255) * (1 - amount) +
					((explored >> shift) & 255) * amount;
			}
			image.data[offset + 3] = 255 - 89 * amount;
		}
		ctx.putImageData(image, 0, 0);
		if (this.explored.texture === Texture.EMPTY || this.explored.texture.width !== bitmap.width ||
			this.explored.texture.height !== bitmap.height) {
			if (this.explored.texture !== Texture.EMPTY) this.explored.texture.destroy(true);
			this.explored.texture = new Texture({
				source: new CanvasSource({ resource: canvas, scaleMode: feather ? "linear" : "nearest" }),
			});
		} else this.explored.texture.source.update();
		return true;
	}

	destroy(): void {
		this.destroyed = true;
		this.stopExploration();
		if (this.masked) this.setMasks(false);
		this.mask.destroy();
		this.fog.destroy();
		if (this.explored.texture !== Texture.EMPTY) this.explored.texture.destroy(true);
		this.explored.destroy();
		this.maskTexture?.destroy(true);
		this.fogTexture?.destroy(true);
		this.coverageTexture?.destroy(true);
	}
}

export function visionRenderer(binding?: ExplorationBinding): MapLayerRendererRegistration {
	return { id: "token-vision", layer: "vision", create: () => new VisionRenderer(binding) };
}
