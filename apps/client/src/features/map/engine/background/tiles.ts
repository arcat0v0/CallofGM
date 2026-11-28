/**
 * 大图瓦片数学与缓存（纯逻辑，无 Pixi）。
 *
 * 瓦片坐标以「原图像素」为单位：第 (col,row) 块的左上角为 (col*tileSize, row*tileSize)，
 * 最后一列/行可能不足 tileSize。场景里底图被缩放到 `MapConfig.background` 的宽高，
 * 因此原图空间与场景空间之间差一个缩放。
 */
import type { Rect } from "../view";

export interface TileSet {
	tileSize: number;
	cols: number;
	rows: number;
	/** 原图尺寸 */
	width: number;
	height: number;
}

export interface TileRect {
	col: number;
	row: number;
	key: string;
	/** 原图像素坐标 */
	x: number;
	y: number;
	width: number;
	height: number;
}

export function tileKey(col: number, row: number): string {
	return `${col}:${row}`;
}

export function tileRect(set: TileSet, col: number, row: number): TileRect {
	const x = col * set.tileSize;
	const y = row * set.tileSize;
	return {
		col,
		row,
		key: tileKey(col, row),
		x,
		y,
		width: Math.min(set.tileSize, set.width - x),
		height: Math.min(set.tileSize, set.height - y),
	};
}

/** 场景矩形 → 原图像素矩形（缩放比为 原图尺寸 / 场景尺寸） */
export function sceneRectToImageRect(
	rect: Rect,
	scene: { width: number; height: number },
	image: { width: number; height: number },
): Rect {
	const sx = image.width / scene.width;
	const sy = image.height / scene.height;
	return {
		x: rect.x * sx,
		y: rect.y * sy,
		width: rect.width * sx,
		height: rect.height * sy,
	};
}

/**
 * 与区域（原图像素）相交的瓦片，按到区域中心的距离从近到远排序，
 * 让屏幕中央的瓦片优先加载。
 */
export function visibleTiles(set: TileSet, region: Rect): TileRect[] {
	if (region.width <= 0 || region.height <= 0) {
		return [];
	}
	const minCol = Math.max(0, Math.floor(region.x / set.tileSize));
	const maxCol = Math.min(
		set.cols - 1,
		Math.floor((region.x + region.width) / set.tileSize),
	);
	const minRow = Math.max(0, Math.floor(region.y / set.tileSize));
	const maxRow = Math.min(
		set.rows - 1,
		Math.floor((region.y + region.height) / set.tileSize),
	);
	const centerX = region.x + region.width / 2;
	const centerY = region.y + region.height / 2;
	const tiles: Array<TileRect & { distance: number }> = [];
	for (let row = minRow; row <= maxRow; row += 1) {
		for (let col = minCol; col <= maxCol; col += 1) {
			const tile = tileRect(set, col, row);
			if (tile.width <= 0 || tile.height <= 0) {
				continue;
			}
			tiles.push({
				...tile,
				distance: Math.hypot(
					tile.x + tile.width / 2 - centerX,
					tile.y + tile.height / 2 - centerY,
				),
			});
		}
	}
	tiles.sort((a, b) => a.distance - b.distance);
	return tiles.map(({ distance: _distance, ...tile }) => tile);
}

/**
 * 是否需要加载瓦片：预览图的像素密度已经够用时（缩小查看全图）只显示预览。
 *
 * @param viewScale 视口缩放（屏幕像素 / 场景像素）
 * @param resolution 渲染分辨率（设备像素比）
 * @param previewDensity 预览图每个场景像素对应的预览像素数
 */
export function needsTileDetail(
	viewScale: number,
	resolution: number,
	previewDensity: number,
): boolean {
	return viewScale * resolution > previewDensity * 1.05;
}

/** 预览图相对场景的像素密度；没有预览尺寸时按「最长边 maxPreviewPx」估算 */
export function previewDensity(
	scene: { width: number; height: number },
	preview: { width: number; height: number } | undefined,
	maxPreviewPx: number,
): number {
	if (preview) {
		return preview.width / scene.width;
	}
	return Math.min(1, maxPreviewPx / Math.max(scene.width, scene.height));
}

/**
 * LRU 缓存：只负责记录使用顺序并算出该淘汰谁，不碰具体资源（纹理销毁由调用方做）。
 * `evict` 永远不会淘汰 `keep` 里的键（当前可见的瓦片）。
 */
export class LruCache<K, V> {
	private readonly map = new Map<K, V>();

	get size(): number {
		return this.map.size;
	}

	has(key: K): boolean {
		return this.map.has(key);
	}

	/** 读取并标记为最近使用 */
	get(key: K): V | undefined {
		const value = this.map.get(key);
		if (value !== undefined) {
			this.map.delete(key);
			this.map.set(key, value);
		}
		return value;
	}

	set(key: K, value: V): void {
		this.map.delete(key);
		this.map.set(key, value);
	}

	delete(key: K): V | undefined {
		const value = this.map.get(key);
		this.map.delete(key);
		return value;
	}

	keys(): K[] {
		return [...this.map.keys()];
	}

	values(): V[] {
		return [...this.map.values()];
	}

	entries(): Array<[K, V]> {
		return [...this.map.entries()];
	}

	/** 超出 `limit` 时从最久未用起淘汰（跳过 `keep`），返回被淘汰的条目 */
	evict(limit: number, keep: ReadonlySet<K>): Array<[K, V]> {
		const evicted: Array<[K, V]> = [];
		for (const [key, value] of this.map) {
			if (this.map.size - evicted.length <= limit) {
				break;
			}
			if (!keep.has(key)) {
				evicted.push([key, value]);
			}
		}
		for (const [key] of evicted) {
			this.map.delete(key);
		}
		return evicted;
	}

	clear(): Array<[K, V]> {
		const all = [...this.map];
		this.map.clear();
		return all;
	}
}
