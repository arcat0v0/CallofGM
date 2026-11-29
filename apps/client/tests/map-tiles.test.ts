import { describe, expect, test } from "bun:test";
import { MapMediaLayer } from "@cogm/shared";
import { planBackground } from "../src/features/map/engine/background/source-plan";
import {
	LruCache,
	needsTileDetail,
	previewDensity,
	sceneRectToImageRect,
	tileKey,
	tileRect,
	visibleTiles,
} from "../src/features/map/engine/background/tiles";
import { QUALITY_PROFILES } from "../src/features/map/engine/quality";
import {
	mediaMetaUrl,
	mediaTileUrl,
	mediaVariantUrl,
} from "../src/lib/api";

// 12000 x 9000 原图，4096 切片：3 列 3 行，最后一列宽 3808、最后一行高 808
const tiles = { tileSize: 4096, cols: 3, rows: 3, width: 12000, height: 9000 };

describe("tile geometry", () => {
	test("the last row and column are smaller than tileSize", () => {
		expect(tileRect(tiles, 0, 0)).toMatchObject({
			x: 0,
			y: 0,
			width: 4096,
			height: 4096,
			key: tileKey(0, 0),
		});
		expect(tileRect(tiles, 2, 2)).toMatchObject({
			x: 8192,
			y: 8192,
			width: 3808,
			height: 808,
		});
	});

	test("visibleTiles returns only intersecting tiles, nearest to the center first", () => {
		const region = { x: 3000, y: 3000, width: 2000, height: 2000 };
		const visible = visibleTiles(tiles, region);
		expect(visible.map((tile) => tile.key).sort()).toEqual([
			"0:0",
			"0:1",
			"1:0",
			"1:1",
		]);
		const single = visibleTiles(tiles, {
			x: 100,
			y: 100,
			width: 500,
			height: 500,
		});
		expect(single.map((tile) => tile.key)).toEqual(["0:0"]);
	});

	test("visibleTiles orders by distance to the region center", () => {
		// 视口跨过四块的交界，但中心更靠近 0:0 的中心
		const visible = visibleTiles(tiles, {
			x: 3000,
			y: 3000,
			width: 1500,
			height: 1500,
		});
		expect(visible).toHaveLength(4);
		expect(visible[0]?.key).toBe("0:0");
		const nearBoundary = visibleTiles(tiles, {
			x: 4000,
			y: 4000,
			width: 1000,
			height: 1000,
		});
		expect(nearBoundary[0]?.key).toBe("1:1");
		expect(nearBoundary).toHaveLength(4);
	});

	test("regions outside the image or with no area produce no tiles", () => {
		expect(
			visibleTiles(tiles, { x: 20000, y: 20000, width: 100, height: 100 }),
		).toEqual([]);
		expect(
			visibleTiles(tiles, { x: -500, y: -500, width: 100, height: 100 }),
		).toEqual([]);
		expect(visibleTiles(tiles, { x: 0, y: 0, width: 0, height: 100 })).toEqual(
			[],
		);
	});

	test("a region covering everything returns every tile exactly once", () => {
		const all = visibleTiles(tiles, {
			x: -100,
			y: -100,
			width: 20000,
			height: 20000,
		});
		expect(all).toHaveLength(9);
		expect(new Set(all.map((tile) => tile.key)).size).toBe(9);
	});

	test("scene rects map into image pixel space by the size ratio", () => {
		const rect = sceneRectToImageRect(
			{ x: 100, y: 50, width: 200, height: 100 },
			{ width: 6000, height: 4500 },
			{ width: 12000, height: 9000 },
		);
		expect(rect).toEqual({ x: 200, y: 100, width: 400, height: 200 });
	});
});

describe("tile detail threshold", () => {
	test("zoomed out far enough, the preview alone is enough", () => {
		// 16384 宽场景、2048 预览：预览密度 0.125
		const density = previewDensity(
			{ width: 16384, height: 16384 },
			{ width: 2048, height: 2048 },
			2048,
		);
		expect(density).toBeCloseTo(0.125, 6);
		expect(needsTileDetail(0.1, 1, density)).toBe(false);
		expect(needsTileDetail(0.125, 1, density)).toBe(false);
		expect(needsTileDetail(0.5, 1, density)).toBe(true);
		// 高分屏同样的缩放需要更早启用瓦片
		expect(needsTileDetail(0.1, 2, density)).toBe(true);
	});

	test("without preview size the density is estimated from the 2048 cap", () => {
		expect(
			previewDensity({ width: 8192, height: 4096 }, undefined, 2048),
		).toBeCloseTo(0.25, 6);
		expect(previewDensity({ width: 1000, height: 800 }, undefined, 2048)).toBe(
			1,
		);
	});
});

describe("tile LRU cache", () => {
	test("evicts the least recently used entries beyond the limit", () => {
		const cache = new LruCache<string, number>();
		cache.set("a", 1);
		cache.set("b", 2);
		cache.set("c", 3);
		cache.get("a"); // a 变为最近使用
		const evicted = cache.evict(2, new Set());
		expect(evicted).toEqual([["b", 2]]);
		expect(cache.keys()).toEqual(["c", "a"]);
	});

	test("never evicts protected (currently visible) keys even over the limit", () => {
		const cache = new LruCache<string, number>();
		for (const [key, value] of [
			["a", 1],
			["b", 2],
			["c", 3],
			["d", 4],
		] as const) {
			cache.set(key, value);
		}
		const evicted = cache.evict(1, new Set(["a", "b"]));
		expect(evicted.map(([key]) => key)).toEqual(["c", "d"]);
		expect(cache.keys()).toEqual(["a", "b"]);
		expect(cache.size).toBe(2);
	});

	test("a zero limit with nothing protected clears everything", () => {
		const cache = new LruCache<string, number>();
		cache.set("a", 1);
		cache.set("b", 2);
		expect(cache.evict(0, new Set())).toHaveLength(2);
		expect(cache.size).toBe(0);
	});

	test("clear returns all entries", () => {
		const cache = new LruCache<string, number>();
		cache.set("a", 1);
		expect(cache.clear()).toEqual([["a", 1]]);
		expect(cache.size).toBe(0);
	});
});

describe("background source plan", () => {
	const image = MapMediaLayer.parse({
		assetId: "asset-1",
		kind: "image",
		width: 12000,
		height: 9000,
	});
	const meta = {
		kind: "image" as const,
		width: 12000,
		height: 9000,
		variants: { preview: { width: 2048, height: 1536 } },
		tiles,
	};

	test("tiled assets on medium/high load the preview plus viewport tiles", () => {
		for (const profile of [QUALITY_PROFILES.medium, QUALITY_PROFILES.high]) {
			const plan = planBackground({
				layer: image,
				meta,
				profile,
				maxTextureSize: 16384,
			});
			expect(plan).toEqual({
				type: "image-tiled",
				previewUrl: mediaVariantUrl("asset-1", "preview"),
				previewSize: { width: 2048, height: 1536 },
				tiles,
			});
		}
	});

	test("the low tier only ever uses the 2048 preview, even for tiled assets", () => {
		expect(
			planBackground({
				layer: image,
				meta,
				profile: QUALITY_PROFILES.low,
				maxTextureSize: 16384,
			}),
		).toEqual({
			type: "image-preview",
			url: mediaVariantUrl("asset-1", "preview"),
		});
	});

	test("an untiled small image loads in full", () => {
		const small = MapMediaLayer.parse({
			assetId: "small",
			kind: "image",
			width: 2000,
			height: 1500,
		});
		expect(
			planBackground({
				layer: small,
				meta: { width: 2000, height: 1500 },
				profile: QUALITY_PROFILES.high,
				maxTextureSize: 4096,
			}),
		).toEqual({ type: "image-full", url: "/api/v1/media/small" });
	});

	test("when /meta failed (null) medium/high fall back to the full image", () => {
		const small = MapMediaLayer.parse({
			assetId: "small",
			kind: "image",
			width: 2000,
			height: 1500,
		});
		expect(
			planBackground({
				layer: small,
				meta: null,
				profile: QUALITY_PROFILES.medium,
				maxTextureSize: 4096,
			}),
		).toEqual({ type: "image-full", url: "/api/v1/media/small" });
		// 低档即使没有 meta 也直接取预览（服务端无派生时回退原图）
		expect(
			planBackground({
				layer: small,
				meta: null,
				profile: QUALITY_PROFILES.low,
				maxTextureSize: 4096,
			}).type,
		).toBe("image-preview");
	});

	test("an untiled image larger than the GPU texture limit uses the preview", () => {
		expect(
			planBackground({
				layer: image,
				meta: { width: 12000, height: 9000 },
				profile: QUALITY_PROFILES.high,
				maxTextureSize: 8192,
			}).type,
		).toBe("image-preview");
	});

	test("video layers play the original and ignore meta", () => {
		const video = MapMediaLayer.parse({
			assetId: "clip",
			kind: "video",
			width: 1920,
			height: 1080,
		});
		expect(
			planBackground({
				layer: video,
				meta: null,
				profile: QUALITY_PROFILES.low,
				maxTextureSize: 4096,
			}),
		).toEqual({ type: "video", url: "/api/v1/media/clip" });
	});
});

describe("media url helpers", () => {
	test("variant, tile and meta URLs follow the media contract", () => {
		expect(mediaVariantUrl("a b", "thumb")).toBe(
			"/api/v1/media/a%20b?variant=thumb",
		);
		expect(mediaVariantUrl("x", "preview")).toBe(
			"/api/v1/media/x?variant=preview",
		);
		expect(mediaTileUrl("x", 2, 1)).toBe("/api/v1/media/x/tiles/2/1");
		expect(mediaMetaUrl("x")).toBe("/api/v1/media/x/meta");
	});
});
