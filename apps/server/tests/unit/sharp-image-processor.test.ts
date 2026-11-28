import { describe, expect, test } from "bun:test";
import {
	MEDIA_PREVIEW_MAX_PX,
	MEDIA_THUMB_MAX_PX,
	MEDIA_TILE_SIZE_PX,
} from "@cogm/shared";
import sharp from "sharp";
import {
	derivativeStorageKeys,
	ImageDimensionsExceededError,
	InvalidFileContentError,
	SharpImageProcessor,
	tileStorageKey,
	variantStorageKey,
} from "@/modules/media";
import {
	makeJpegWithOrientation,
	makePng,
	makeWebp,
} from "../helpers/media-fixtures";

const processor = new SharpImageProcessor();
const KEY = "asset-key.png";

async function dims(data: Uint8Array) {
	const info = await sharp(data).metadata();
	return { width: info.width, height: info.height, format: info.format };
}

describe("SharpImageProcessor", () => {
	test("small image: records size and writes only a thumbnail", async () => {
		const result = await processor.process(KEY, await makePng(300, 200));
		expect(result.metadata).toEqual({
			kind: "image",
			width: 300,
			height: 200,
			variants: { thumb: { width: 300, height: 200 } },
		});
		expect(result.derivatives.map((file) => file.key)).toEqual([
			variantStorageKey(KEY, "thumb"),
		]);
		expect(await dims(result.derivatives[0]!.data)).toEqual({
			width: 300,
			height: 200,
			format: "webp",
		});
	});

	test("larger image gets a 512px thumbnail and a 2048px preview, no tiles", async () => {
		const result = await processor.process(KEY, await makePng(3000, 1500));
		expect(result.metadata.variants?.thumb).toEqual({ width: 512, height: 256 });
		expect(result.metadata.variants?.preview).toEqual({
			width: MEDIA_PREVIEW_MAX_PX,
			height: 1024,
		});
		expect(result.metadata.tiles).toBeUndefined();
		const byKey = new Map(result.derivatives.map((file) => [file.key, file]));
		const thumb = byKey.get(variantStorageKey(KEY, "thumb"))!;
		const preview = byKey.get(variantStorageKey(KEY, "preview"))!;
		expect(await dims(thumb.data)).toEqual({
			width: MEDIA_THUMB_MAX_PX,
			height: 256,
			format: "webp",
		});
		expect(await dims(preview.data)).toEqual({ width: 2048, height: 1024, format: "webp" });
	});

	test("5000x300 image is cut into 2 tiles, the last one narrower", async () => {
		const result = await processor.process(KEY, await makePng(5000, 300));
		expect(result.metadata.tiles).toEqual({
			tileSize: MEDIA_TILE_SIZE_PX,
			cols: 2,
			rows: 1,
			width: 5000,
			height: 300,
		});
		// 最长边 5000 > 2048，同时有预览
		expect(result.metadata.variants?.preview).toEqual({ width: 2048, height: 123 });

		const keys = result.derivatives.map((file) => file.key);
		expect(keys).toContain(tileStorageKey(KEY, 0, 0));
		expect(keys).toContain(tileStorageKey(KEY, 1, 0));
		// 元数据登记的键与实际产物一一对应
		expect([...keys].sort()).toEqual(
			derivativeStorageKeys(KEY, result.metadata).sort(),
		);

		const tile0 = result.derivatives.find((f) => f.key === tileStorageKey(KEY, 0, 0))!;
		const tile1 = result.derivatives.find((f) => f.key === tileStorageKey(KEY, 1, 0))!;
		expect(await dims(tile0.data)).toEqual({ width: 4096, height: 300, format: "webp" });
		expect(await dims(tile1.data)).toEqual({ width: 904, height: 300, format: "webp" });
	});

	test("tall image tiles by rows", async () => {
		const result = await processor.process(KEY, await makePng(200, 4500));
		expect(result.metadata.tiles).toMatchObject({ cols: 1, rows: 2, width: 200, height: 4500 });
		const tile = result.derivatives.find((f) => f.key === tileStorageKey(KEY, 0, 1))!;
		expect(await dims(tile.data)).toEqual({ width: 200, height: 404, format: "webp" });
	});

	test("exactly 4096px is not tiled", async () => {
		const result = await processor.process(KEY, await makePng(4096, 100));
		expect(result.metadata.tiles).toBeUndefined();
	});

	test("EXIF orientation is applied to the reported size and every derivative", async () => {
		// 原始像素 5000x300，orientation 6（顺时针 90 度）→ 显示尺寸 300x5000
		const jpeg = await makeJpegWithOrientation(5000, 300, 6);
		const result = await processor.process("rotated.jpg", jpeg);
		expect(result.metadata.width).toBe(300);
		expect(result.metadata.height).toBe(5000);
		expect(result.metadata.tiles).toMatchObject({ cols: 1, rows: 2, width: 300, height: 5000 });
		const thumb = result.derivatives.find((f) => f.key === variantStorageKey("rotated.jpg", "thumb"))!;
		expect(await dims(thumb.data)).toMatchObject({ width: 30, height: 512 });
		const tile = result.derivatives.find((f) => f.key === tileStorageKey("rotated.jpg", 0, 1))!;
		expect(await dims(tile.data)).toMatchObject({ width: 300, height: 904 });
	});

	test("webp with alpha keeps working", async () => {
		const result = await processor.process("a.webp", await makeWebp(64, 32));
		expect(result.metadata).toMatchObject({ kind: "image", width: 64, height: 32 });
	});

	test("rejects images over the pixel cap with a stable dimensions error", async () => {
		const guarded = new SharpImageProcessor({ maxInputPixels: 10_000 });
		const error = await guarded
			.process(KEY, await makePng(200, 200))
			.catch((e: unknown) => e);
		expect(error).toBeInstanceOf(ImageDimensionsExceededError);
		expect((error as ImageDimensionsExceededError).code).toBe("IMAGE_DIMENSIONS_EXCEEDED");
		expect((error as ImageDimensionsExceededError).statusCode).toBe(400);
		// 刚好等于上限时放行
		const ok = await guarded.process(KEY, await makePng(100, 100));
		expect(ok.metadata.width).toBe(100);
	});

	test("undecodable bytes raise InvalidFileContentError", async () => {
		const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
		const error = await processor.process(KEY, fakePng).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(InvalidFileContentError);
		expect((error as InvalidFileContentError).code).toBe("INVALID_FILE_CONTENT");
	});
});
