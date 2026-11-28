import type { MapConfig, MapMediaLayer, SceneLevelId } from "@cogm/shared";
import { Container, Sprite } from "pixi.js";
import { type BackgroundPlan, planBackground } from "../background/source-plan";
import { TileManager } from "../background/tile-manager";
import {
	fetchMediaMeta,
	loadImageTexture,
	loadVideoTexture,
} from "../background/texture-loader";
import type {
	MapLayerRenderer,
	MapRenderContext,
	MapViewInfo,
} from "../layers";

type Size = { width: number; height: number };

/** 一份已加载的底图/前景：根容器 + 排布/着色/视图回调 + 释放 */
interface LoadedMedia {
	root: Container;
	setSize(size: Size): void;
	setTint(tint: string | undefined): void;
	onView?(info: MapViewInfo): void;
	destroy(): void;
}

function layerSignature(layer: MapMediaLayer | null): string | null {
	return layer ? `${layer.assetId}|${layer.kind}` : null;
}

function isAbort(error: unknown): boolean {
	return error instanceof DOMException && error.name === "AbortError";
}

const FOREGROUND_Z_INDEX = -1_000_000;

/**
 * 底图 / 前景渲染器。同一实现服务两个槽位：
 * - `background`：挂在 background 图层，尺寸即场景矩形；
 * - `foreground`：挂在 tilesOverhead 图层最底层（压在 token 之上、迷雾之下），拉伸到场景矩形。
 *
 * 加载方案由 `planBackground` 决定：整图 / 预览 / 预览打底 + 视口瓦片 / 视频。
 * 新底图在后台加载完成后再替换旧的，切换时不闪烁；`/meta` 失败时自动降级。
 */
export class MediaLayerRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly root = new Container({ label: "map-media" });
	private current: LoadedMedia | null = null;
	private currentSignature: string | null = null;
	private abort: AbortController | null = null;
	private seq = 0;
	private destroyed = false;
	private levelId: SceneLevelId = null;

	constructor(private readonly slot: "background" | "foreground" | "lower") {}

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		if (this.slot === "foreground") {
			ctx.layer.sortableChildren = true;
			this.root.zIndex = FOREGROUND_Z_INDEX;
		}
		if (this.slot === "lower") this.root.alpha = 0.35;
		ctx.layer.addChild(this.root);
		this.apply(ctx.engine.config);
	}

	onConfigChanged(config: MapConfig): void {
		this.apply(config);
	}

	onViewChanged(info: MapViewInfo): void {
		this.current?.onView?.(info);
	}

	private apply(config: MapConfig): void {
		const levelId = this.ctx.store.getLevelId?.() ?? null;
		const base = this.ctx.store.getMapConfig() ?? config;
		const floorIndex = base.levels.findIndex(({ id }) => id === levelId);
		const layer = this.slot === "lower"
			? base.showLowerLevels && floorIndex >= 0
				? base.levels.slice(0, floorIndex).reverse().find(({ background }) => background)?.background ?? base.background
				: null
			: config[this.slot];
		const signature = layerSignature(layer);
		if (this.levelId !== levelId) {
			this.levelId = levelId;
			this.currentSignature = null;
			this.disposeCurrent();
		}
		if (signature !== this.currentSignature) {
			this.currentSignature = signature;
			void this.load(layer);
			return;
		}
		this.current?.setSize(this.slot === "lower" && layer ? layer : this.ctx.engine.sceneSize);
		this.current?.setTint(layer?.tint);
	}

	private status(
		status: "idle" | "loading" | "ready" | "error",
		error?: unknown,
	): void {
		if (this.slot === "background") {
			this.ctx.engine.setBackgroundStatus(status, error);
		} else if (status === "error" && this.slot !== "lower") {
			this.ctx.engine.reportError(error, false);
		}
	}

	private async load(layer: MapMediaLayer | null): Promise<void> {
		const seq = ++this.seq;
		this.abort?.abort();
		if (!layer) {
			this.disposeCurrent();
			this.ctx.engine.invalidate();
			this.status("idle");
			return;
		}
		const abort = new AbortController();
		this.abort = abort;
		this.status("loading");
		const { engine } = this.ctx;
		try {
			const meta =
				layer.kind === "video" || engine.profile.previewOnly
					? null
					: await fetchMediaMeta(layer.assetId, abort.signal);
			if (seq !== this.seq) {
				return;
			}
			const plan = planBackground({
				layer,
				meta,
				profile: engine.profile,
				maxTextureSize: engine.maxTextureSize,
			});
			const media = await this.build(plan, layer, abort.signal);
			if (seq !== this.seq || this.destroyed) {
				media.destroy();
				return;
			}
			this.disposeCurrent();
			this.current = media;
			this.root.addChild(media.root);
			media.setSize(this.slot === "lower" ? layer : engine.sceneSize);
			media.setTint(layer.tint);
			media.onView?.(engine.viewInfo());
			// 前景槽位不上报加载状态，且这是异步回调：显式通知引擎重绘
			engine.invalidate();
			this.status("ready");
		} catch (error) {
			if (seq !== this.seq || isAbort(error)) {
				return;
			}
			this.status("error", error);
		}
	}

	private async build(
		plan: BackgroundPlan,
		layer: MapMediaLayer,
		signal: AbortSignal,
	): Promise<LoadedMedia> {
		const { engine } = this.ctx;
		switch (plan.type) {
			case "video": {
				const loaded = await loadVideoTexture(
					plan.url,
					{ updateFps: engine.profile.videoUpdateFps },
					signal,
				);
				const stopGesture = loaded.playOnGesture(engine.canvas);
				// 视频播放期间每帧都要上传新的视频帧，需要引擎持续渲染；暂停（含自动播放被拦截）时释放
				const stopHold = holdWhilePlaying(loaded.video, () => engine.holdFrames());
				return spriteMedia(new Sprite(loaded.texture), () => {
					stopHold();
					stopGesture();
					loaded.dispose();
				});
			}
			case "image-full":
			case "image-preview": {
				const loaded = await loadImageTexture(plan.url, signal);
				return spriteMedia(new Sprite(loaded.texture), loaded.dispose);
			}
			case "image-tiled": {
				const base = await loadImageTexture(plan.previewUrl, signal);
				const tiles = new TileManager(
					layer.assetId,
					plan.tiles,
					engine.sceneSize,
					plan.previewSize,
					engine.profile,
					() => engine.invalidate(),
				);
				const root = new Container({ label: "map-media-tiled" });
				const sprite = new Sprite(base.texture);
				root.addChild(sprite, tiles.container);
				return {
					root,
					setSize(size) {
						sprite.width = size.width;
						sprite.height = size.height;
						tiles.relayout(size);
					},
					setTint(tint) {
						sprite.tint = tint ?? "white";
						tiles.container.children.forEach((child) => {
							if (child instanceof Sprite) {
								child.tint = tint ?? "white";
							}
						});
					},
					onView(info) {
						tiles.request({
							visible: info.visible,
							viewScale: info.view.scale,
							resolution: info.resolution,
						});
					},
					destroy() {
						tiles.destroy();
						root.destroy({ children: true });
						base.dispose();
					},
				};
			}
		}
	}

	private disposeCurrent(): void {
		if (this.current) {
			this.root.removeChild(this.current.root);
			this.current.destroy();
			this.current = null;
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.seq += 1;
		this.abort?.abort();
		this.abort = null;
		this.disposeCurrent();
		this.root.destroy({ children: true });
	}
}

/**
 * 视频播放时占用引擎的持续渲染，暂停 / 结束 / 销毁时释放。返回的函数在销毁时调用。
 * 视频被浏览器暂停（标签页隐藏、自动播放被拦截）时不空转，恢复播放时自动重新申请。
 */
function holdWhilePlaying(
	video: HTMLVideoElement,
	acquire: () => () => void,
): () => void {
	let release: (() => void) | null = null;
	const update = () => {
		const playing = !video.paused && !video.ended;
		if (playing && release === null) {
			release = acquire();
		} else if (!playing && release !== null) {
			release();
			release = null;
		}
	};
	const events = ["play", "playing", "pause", "ended", "emptied"] as const;
	for (const name of events) {
		video.addEventListener(name, update);
	}
	update();
	return () => {
		for (const name of events) {
			video.removeEventListener(name, update);
		}
		release?.();
		release = null;
	};
}

function spriteMedia(sprite: Sprite, dispose: () => void): LoadedMedia {
	const root = new Container({ label: "map-media-sprite" });
	root.addChild(sprite);
	return {
		root,
		setSize(size) {
			sprite.width = size.width;
			sprite.height = size.height;
		},
		setTint(tint) {
			sprite.tint = tint ?? "white";
		},
		destroy() {
			root.destroy({ children: true });
			dispose();
		},
	};
}
