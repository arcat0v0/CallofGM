import { Container, Graphics, RenderTexture, Sprite, Texture } from "pixi.js";
import type { MapConfig } from "@cogm/shared";
import type {
	MapLayerRenderer,
	MapRenderContext,
} from "../engine/layers";
import {
	buildFogDrawPlan,
	fogAlpha,
	fogMaskScale,
	fogOpsFromDocs,
} from "./fog-compose";

/** 遮罩纹理长边上限：低画质更省显存，其余受 GPU 纹理上限约束 */
const MASK_MAX_PX: Record<string, number> = { low: 2048, medium: 4096, high: 4096 };

/**
 * 手动迷雾渲染器（`fog` 图层，在贴图之上、笔记之下）。
 *
 * 启用迷雾（`config.fog.enabled`）后，整张画布默认被遮住；`fogReveals` 按顺序往遮罩纹理上
 * 「擦除（揭开）/ 涂回（遮蔽）」多边形。玩家看到不透明遮罩，GM 看到半透明遮罩（能看到下面的内容）。
 * 遮罩是一张缩放过的 RenderTexture（长边有上限），数据变化时合并到下一帧重绘。
 */
export class FogLayerRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly root = new Container({ label: "fog" });
	private readonly sprite = new Sprite();
	private texture: RenderTexture | null = null;
	private scheduled = false;
	private destroyed = false;

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		const { engine, store, bag } = ctx;
		this.root.eventMode = "none";
		this.sprite.visible = false;
		this.root.addChild(this.sprite);
		ctx.layer.addChild(this.root);
		bag.add(
			store.subscribe((change) => {
				if (
					change.type === "reset" ||
					change.type === "access" ||
					(change.type === "docs" && change.collection === "fogReveals")
				) {
					this.schedule();
				}
			}),
		);
		bag.add(engine.colors.onChange(() => this.schedule()));
		this.schedule();
	}

	onConfigChanged(config: MapConfig, previous: MapConfig | null): void {
		const geometryChanged =
			previous === null ||
			config.fog.enabled !== previous.fog.enabled ||
			config.padding !== previous.padding ||
			config.background?.width !== previous.background?.width ||
			config.background?.height !== previous.background?.height ||
			config.canvas.width !== previous.canvas.width ||
			config.canvas.height !== previous.canvas.height;
		if (geometryChanged) {
			this.schedule();
		}
	}

	/** 合并同一帧内的多次变化 */
	private schedule(): void {
		if (this.scheduled || this.destroyed) {
			return;
		}
		this.scheduled = true;
		this.ctx.engine.pixi.app.ticker.addOnce(() => {
			this.scheduled = false;
			if (!this.destroyed) {
				this.rebuild();
			}
		});
	}

	private rebuild(): void {
		const { engine, store } = this.ctx;
		const enabled = engine.config.fog.enabled;
		if (!enabled) {
			this.sprite.visible = false;
			this.releaseTexture();
			return;
		}
		const canvas = engine.canvasBounds;
		const maxPx = Math.min(
			engine.maxTextureSize,
			MASK_MAX_PX[engine.profile.tier] ?? 4096,
		);
		const scale = fogMaskScale(canvas, maxPx);
		const width = Math.max(1, Math.ceil(canvas.width * scale));
		const height = Math.max(1, Math.ceil(canvas.height * scale));
		if (!this.texture || this.texture.width !== width || this.texture.height !== height) {
			this.releaseTexture();
			this.texture = RenderTexture.create({
				width,
				height,
				resolution: 1,
				antialias: true,
			});
		}
		const fog = engine.colors.resolveVar("--color-map-fog").color;
		const plan = buildFogDrawPlan(
			fogOpsFromDocs(store.getDocs("fogReveals")),
			{ x: canvas.x, y: canvas.y },
			scale,
		);
		const stage = new Container();
		stage.addChild(new Graphics().rect(0, 0, width, height).fill({ color: fog }));
		for (const step of plan) {
			const polygon = new Graphics().poly(step.polygon, true).fill({ color: fog });
			if (step.mode === "reveal") {
				polygon.blendMode = "erase";
			}
			stage.addChild(polygon);
		}
		engine.pixi.app.renderer.render({
			container: stage,
			target: this.texture,
			clear: true,
			clearColor: [0, 0, 0, 0],
		});
		stage.destroy({ children: true });

		this.sprite.texture = this.texture;
		this.sprite.position.set(canvas.x, canvas.y);
		this.sprite.width = canvas.width;
		this.sprite.height = canvas.height;
		this.sprite.alpha = fogAlpha(store.permissions.isGm);
		this.sprite.visible = true;
	}

	private releaseTexture(): void {
		if (this.texture) {
			this.sprite.texture = Texture.EMPTY;
			this.texture.destroy(true);
			this.texture = null;
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.sprite.texture = Texture.EMPTY;
		this.texture?.destroy(true);
		this.texture = null;
		this.root.destroy({ children: true });
	}
}
