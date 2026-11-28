import { Container, Sprite } from "pixi.js";
import { mediaTileUrl } from "@/lib/api";
import type { QualityProfile } from "../quality";
import { inflateRect, type Rect } from "../view";
import { type LoadedTexture, loadImageTexture } from "./texture-loader";
import {
	LruCache,
	needsTileDetail,
	previewDensity,
	sceneRectToImageRect,
	type TileRect,
	type TileSet,
	visibleTiles,
} from "./tiles";
import { FALLBACK_PREVIEW_MAX_PX } from "./source-plan";

/** 同时进行的瓦片请求数 */
const MAX_IN_FLIGHT = 3;
/** 视口变化后合并更新的等待时间 */
const UPDATE_DELAY_MS = 90;
/** 视口外预取的边距（占视口尺寸的比例） */
const PREFETCH_MARGIN = 0.2;

export interface TileViewInfo {
	/** 可见的场景矩形 */
	visible: Rect;
	viewScale: number;
	resolution: number;
}

interface TileEntry {
	sprite: Sprite;
	loaded: LoadedTexture;
}

/**
 * 按视口按需加载瓦片：预览图打底，放大到预览像素不够用时叠加可见瓦片。
 * 缓存为 LRU，同屏可见的瓦片不会被淘汰；同屏瓦片过多（缩小查看）时退回预览。
 */
export class TileManager {
	readonly container = new Container({ label: "map-tiles" });
	private readonly cache = new LruCache<string, TileEntry>();
	private readonly loading = new Map<string, AbortController>();
	private lastInfo: TileViewInfo | null = null;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private destroyed = false;
	private scene: { width: number; height: number };

	constructor(
		private readonly assetId: string,
		private readonly tiles: TileSet,
		scene: { width: number; height: number },
		private readonly previewSize: { width: number; height: number } | undefined,
		private readonly profile: QualityProfile,
		/** 瓦片显隐 / 加载 / 淘汰后调用：这些发生在定时器与网络回调里，引擎需要被告知重绘 */
		private readonly onChange: () => void = () => undefined,
	) {
		this.scene = { ...scene };
		this.container.visible = false;
	}

	/** 视口变化时调用，内部合并为一次更新 */
	request(info: TileViewInfo): void {
		this.lastInfo = info;
		if (this.timer !== null || this.destroyed) {
			return;
		}
		this.timer = setTimeout(() => {
			this.timer = null;
			this.update();
		}, UPDATE_DELAY_MS);
	}

	private cancelOutside(keep: ReadonlySet<string>): void {
		for (const [key, controller] of this.loading) {
			if (!keep.has(key)) {
				controller.abort();
				this.loading.delete(key);
			}
		}
	}

	private update(): void {
		const info = this.lastInfo;
		if (!info || this.destroyed) {
			return;
		}
		const density = previewDensity(
			this.scene,
			this.previewSize,
			FALLBACK_PREVIEW_MAX_PX,
		);
		const noDetail = () => {
			this.container.visible = false;
			this.cancelOutside(new Set());
			this.onChange();
		};
		if (!needsTileDetail(info.viewScale, info.resolution, density)) {
			noDetail();
			return;
		}
		const margin = Math.max(info.visible.width, info.visible.height) * PREFETCH_MARGIN;
		const region = sceneRectToImageRect(
			inflateRect(info.visible, margin),
			this.scene,
			this.tiles,
		);
		const wanted = visibleTiles(this.tiles, region);
		if (wanted.length === 0 || wanted.length > this.profile.maxVisibleTiles) {
			noDetail();
			return;
		}
		this.container.visible = true;
		this.onChange();
		const keep = new Set(wanted.map((tile) => tile.key));
		this.cancelOutside(keep);
		for (const tile of wanted) {
			if (this.loading.size >= MAX_IN_FLIGHT) {
				break;
			}
			if (!this.cache.has(tile.key) && !this.loading.has(tile.key)) {
				void this.load(tile);
			} else {
				this.cache.get(tile.key);
			}
		}
		this.dispose(this.cache.evict(this.profile.tileCache, keep));
		this.onChange();
	}

	private async load(tile: TileRect): Promise<void> {
		const controller = new AbortController();
		this.loading.set(tile.key, controller);
		try {
			const loaded = await loadImageTexture(
				mediaTileUrl(this.assetId, tile.col, tile.row),
				controller.signal,
			);
			if (this.destroyed || controller.signal.aborted) {
				loaded.dispose();
				return;
			}
			const sx = this.scene.width / this.tiles.width;
			const sy = this.scene.height / this.tiles.height;
			const sprite = new Sprite(loaded.texture);
			sprite.position.set(tile.x * sx, tile.y * sy);
			sprite.width = tile.width * sx;
			sprite.height = tile.height * sy;
			this.container.addChild(sprite);
			this.cache.set(tile.key, { sprite, loaded });
			this.onChange();
		} catch {
			// 单块失败（取消或网络错误）不影响整体：预览图仍在底下，下次视口变化会重试
		} finally {
			if (this.loading.get(tile.key) === controller) {
				this.loading.delete(tile.key);
			}
			// 一块完成后立刻推进队列里还没发出的请求
			if (!this.destroyed && this.lastInfo) {
				this.request(this.lastInfo);
			}
		}
	}

	private dispose(entries: Array<[string, TileEntry]>): void {
		for (const [, entry] of entries) {
			entry.sprite.destroy();
			entry.loaded.dispose();
		}
	}

	/** 场景尺寸变化后重新排布已加载的瓦片 */
	relayout(scene: { width: number; height: number }): void {
		this.scene = { ...scene };
		const sx = scene.width / this.tiles.width;
		const sy = scene.height / this.tiles.height;
		for (const [key, entry] of this.cache.entries()) {
			const [col, row] = key.split(":").map(Number) as [number, number];
			const x = col * this.tiles.tileSize;
			const y = row * this.tiles.tileSize;
			entry.sprite.position.set(x * sx, y * sy);
			entry.sprite.width = Math.min(this.tiles.tileSize, this.tiles.width - x) * sx;
			entry.sprite.height = Math.min(this.tiles.tileSize, this.tiles.height - y) * sy;
		}
		this.onChange();
	}

	destroy(): void {
		this.destroyed = true;
		if (this.timer !== null) {
			clearTimeout(this.timer);
			this.timer = null;
		}
		for (const controller of this.loading.values()) {
			controller.abort();
		}
		this.loading.clear();
		this.dispose(this.cache.clear());
		this.container.destroy({ children: true });
	}
}
