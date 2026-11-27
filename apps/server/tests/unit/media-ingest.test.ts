import { describe, expect, test } from "bun:test";
import {
	type AssetObjectStore,
	ImageDimensionsExceededError,
	InvalidFileContentError,
	MediaIngest,
	type MediaImageProcessor,
	resolvePurposeRule,
	SharpImageProcessor,
	StorageUnavailableError,
	variantStorageKey,
} from "@/modules/media";
import { bufferRangeReader } from "@/platform/video-probe";
import { makePng, webmVideo } from "../helpers/media-fixtures";

const SITE_LIMIT = 10 * 1024 * 1024;

/** 内存对象库；可指定第 N 次写入失败来模拟 OSS 故障 */
function memoryStore(options: { failOnPut?: number } = {}) {
	const objects = new Map<string, Uint8Array>();
	const removed: string[] = [];
	let puts = 0;
	const store: AssetObjectStore = {
		provider: "local",
		bucket: null,
		put: async (key, data) => {
			puts += 1;
			if (options.failOnPut === puts) {
				throw new StorageUnavailableError("simulated outage");
			}
			objects.set(key, data);
		},
		remove: async (key) => {
			removed.push(key);
			objects.delete(key);
		},
	};
	return { store, objects, removed };
}

const KEY = "asset.png";

async function ingestPng(
	purpose: string,
	store: AssetObjectStore,
	processor: MediaImageProcessor = new SharpImageProcessor(),
) {
	const data = await makePng(5000, 300);
	return new MediaIngest(processor).buildMetadata({
		purpose,
		rule: resolvePurposeRule(purpose, SITE_LIMIT),
		mimeType: "image/png",
		storageKey: KEY,
		store,
		readImage: async () => data,
	});
}

describe("MediaIngest failure policy", () => {
	test("success writes every derivative the metadata promises", async () => {
		const { store, objects } = memoryStore();
		const metadata = await ingestPng("map", store);
		expect([...objects.keys()].sort()).toEqual(
			[
				`${KEY}.preview.webp`,
				`${KEY}.thumb.webp`,
				`${KEY}.tile-0-0.webp`,
				`${KEY}.tile-1-0.webp`,
			].sort(),
		);
		expect(metadata.tiles).toMatchObject({ cols: 2, rows: 1 });
	});

	test("map-family purposes: a write failure fails the upload and rolls back written derivatives", async () => {
		const { store, objects, removed } = memoryStore({ failOnPut: 3 });
		await expect(ingestPng("map", store)).rejects.toBeInstanceOf(
			StorageUnavailableError,
		);
		expect(objects.size).toBe(0);
		// 已写入的和失败那一个都被尝试清理
		expect(removed).toHaveLength(4);
	});

	test("legacy purposes: a write failure keeps the upload, without derivatives, and cleans up", async () => {
		const { store, objects } = memoryStore({ failOnPut: 2 });
		const metadata = await ingestPng("portrait", store);
		expect(metadata).toEqual({ kind: "image", width: 5000, height: 300 });
		expect(objects.size).toBe(0);
	});

	test("decode failure: strict purposes fail, legacy purposes keep the original", async () => {
		const failing: MediaImageProcessor = {
			process: async () => {
				throw new InvalidFileContentError("broken");
			},
		};
		const strict = memoryStore();
		await expect(ingestPng("token", strict.store, failing)).rejects.toBeInstanceOf(
			InvalidFileContentError,
		);
		const lenient = memoryStore();
		expect(await ingestPng("scene", lenient.store, failing)).toEqual({
			kind: "image",
		});
		expect(lenient.objects.size).toBe(0);
	});

	test("pixel-cap rejection is never downgraded, whatever the purpose", async () => {
		const bomb: MediaImageProcessor = {
			process: async () => {
				throw new ImageDimensionsExceededError();
			},
		};
		for (const purpose of ["map", "scene", "general"]) {
			await expect(
				ingestPng(purpose, memoryStore().store, bomb),
			).rejects.toBeInstanceOf(ImageDimensionsExceededError);
		}
	});

	test("derivative keys are derived from the storage key", async () => {
		const { store, objects } = memoryStore();
		await ingestPng("tile", store);
		expect(objects.has(variantStorageKey(KEY, "thumb"))).toBe(true);
	});

	test("non-raster, audio-purpose and reader-less inputs only record a kind", async () => {
		const rule = resolvePurposeRule("general", SITE_LIMIT);
		const never: MediaImageProcessor = {
			process: async () => {
				throw new Error("must not be called");
			},
		};
		const ingest = new MediaIngest(never);
		const { store } = memoryStore();
		const base = { rule, storageKey: KEY, store };
		expect(
			await ingest.buildMetadata({
				...base,
				purpose: "general",
				mimeType: "image/svg+xml",
				readImage: async () => new Uint8Array(),
			}),
		).toEqual({ kind: "image" });
		expect(
			await ingest.buildMetadata({
				...base,
				purpose: "audio",
				mimeType: "image/png",
				readImage: async () => new Uint8Array(),
			}),
		).toEqual({ kind: "image" });
		expect(
			await ingest.buildMetadata({ ...base, purpose: "audio", mimeType: "audio/mpeg" }),
		).toEqual({ kind: "audio" });
		expect(
			await ingest.buildMetadata({
				...base,
				purpose: "general",
				mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
			}),
		).toEqual({ kind: "other" });
	});

	test("video: dimensions recorded, no processor involved", async () => {
		const never: MediaImageProcessor = {
			process: async () => {
				throw new Error("must not be called");
			},
		};
		const data = webmVideo({ width: 800, height: 450 });
		const metadata = await new MediaIngest(never).buildMetadata({
			purpose: "map",
			rule: resolvePurposeRule("map", SITE_LIMIT),
			mimeType: "video/webm",
			storageKey: "v.webm",
			store: memoryStore().store,
			videoReader: bufferRangeReader(data),
		});
		expect(metadata).toEqual({ kind: "video", width: 800, height: 450 });
	});
});
