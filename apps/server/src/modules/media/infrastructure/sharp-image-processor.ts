import {
	MEDIA_PREVIEW_MAX_PX,
	MEDIA_THUMB_MAX_PX,
	MEDIA_TILE_SIZE_PX,
	type MediaAssetMetadata,
} from "@cogm/shared";
import { unzipSync } from "fflate";
import sharp, { type Sharp } from "sharp";
import {
	ImageDimensionsExceededError,
	InvalidFileContentError,
} from "../domain/media-errors";
import {
	DERIVATIVE_CONTENT_TYPE,
	tileStorageKey,
	variantStorageKey,
} from "../domain/media-keys";
import type {
	DerivativeFile,
	MediaImageProcessor,
	ProcessedImage,
} from "../application/ports";

/**
 * 解码像素上限（防解压炸弹）：16384 x 16384。
 * 超过即拒绝，不论用途；libvips 解码内存与像素数成正比。
 */
export const MAX_IMAGE_INPUT_PIXELS = 16_384 * 16_384;

const THUMB_QUALITY = 80;
const PREVIEW_QUALITY = 85;
const TILE_QUALITY = 90;
const TILE_ENTRY = /(?:^|\/)(\d+)_(\d+)\.webp$/;

export interface SharpImageProcessorOptions {
	maxInputPixels?: number;
}

/**
 * 基于 sharp 的图片处理：
 * - 读出（已应用 EXIF 方向的）宽高；
 * - 缩略图 512px（总是生成，最长边不放大）、预览 2048px（仅当原图更大）；
 * - 宽或高超过 4096px 时一次解码切出 4096 瓦片（webp，末行/列按实际尺寸）；
 * - 动图（多帧）只生成缩略图首帧，不做预览与切片，客户端继续使用原图。
 */
export class SharpImageProcessor implements MediaImageProcessor {
	private readonly maxInputPixels: number;

	constructor(options: SharpImageProcessorOptions = {}) {
		this.maxInputPixels = options.maxInputPixels ?? MAX_IMAGE_INPUT_PIXELS;
	}

	async process(storageKey: string, data: Uint8Array): Promise<ProcessedImage> {
		const input = () =>
			sharp(data, { limitInputPixels: this.maxInputPixels, failOn: "error" });

		try {
			const info = await input().metadata();
			if (!info.width || !info.height) {
				throw new InvalidFileContentError("Image has no readable dimensions");
			}
			// EXIF 方向 5-8 表示旋转 90/270 度：浏览器显示时宽高互换
			const swapAxes = (info.orientation ?? 1) >= 5;
			const width = swapAxes ? info.height : info.width;
			const height = swapAxes ? info.width : info.height;
			if (width * height > this.maxInputPixels) {
				throw this.tooLarge();
			}
			const animated = (info.pages ?? 1) > 1;

			const metadata: MediaAssetMetadata = {
				kind: "image",
				width,
				height,
			};
			const derivatives: DerivativeFile[] = [];

			const thumb = await this.resize(input, MEDIA_THUMB_MAX_PX, THUMB_QUALITY);
			derivatives.push({
				key: variantStorageKey(storageKey, "thumb"),
				data: thumb.data,
				contentType: DERIVATIVE_CONTENT_TYPE,
			});
			metadata.variants = { thumb: { width: thumb.width, height: thumb.height } };

			if (!animated && Math.max(width, height) > MEDIA_PREVIEW_MAX_PX) {
				const preview = await this.resize(
					input,
					MEDIA_PREVIEW_MAX_PX,
					PREVIEW_QUALITY,
				);
				derivatives.push({
					key: variantStorageKey(storageKey, "preview"),
					data: preview.data,
					contentType: DERIVATIVE_CONTENT_TYPE,
				});
				metadata.variants.preview = {
					width: preview.width,
					height: preview.height,
				};
			}

			if (
				!animated &&
				(width > MEDIA_TILE_SIZE_PX || height > MEDIA_TILE_SIZE_PX)
			) {
				const cols = Math.ceil(width / MEDIA_TILE_SIZE_PX);
				const rows = Math.ceil(height / MEDIA_TILE_SIZE_PX);
				derivatives.push(
					...(await this.tile(input, storageKey, cols, rows)),
				);
				metadata.tiles = {
					tileSize: MEDIA_TILE_SIZE_PX,
					cols,
					rows,
					width,
					height,
				};
			}

			return { metadata, derivatives };
		} catch (error) {
			throw this.translate(error);
		}
	}

	private async resize(
		input: () => Sharp,
		maxSide: number,
		quality: number,
	): Promise<{ data: Uint8Array; width: number; height: number }> {
		const { data, info } = await input()
			.rotate()
			.resize({
				width: maxSide,
				height: maxSide,
				fit: "inside",
				withoutEnlargement: true,
			})
			.webp({ quality })
			.toBuffer({ resolveWithObject: true });
		return {
			data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
			width: info.width,
			height: info.height,
		};
	}

	/** 单次解码输出整张 4096 瓦片金字塔最底层（zip 容器），再拆成独立文件 */
	private async tile(
		input: () => Sharp,
		storageKey: string,
		cols: number,
		rows: number,
	): Promise<DerivativeFile[]> {
		const archive = await input()
			.rotate()
			.webp({ quality: TILE_QUALITY })
			.tile({
				size: MEDIA_TILE_SIZE_PX,
				overlap: 0,
				layout: "dz",
				depth: "one",
				container: "zip",
			})
			.toBuffer();
		const entries = unzipSync(
			new Uint8Array(archive.buffer, archive.byteOffset, archive.byteLength),
		);

		const byPosition = new Map<string, Uint8Array>();
		for (const [name, bytes] of Object.entries(entries)) {
			const match = TILE_ENTRY.exec(name);
			if (match && bytes.length > 0) {
				byPosition.set(`${match[1]}-${match[2]}`, bytes);
			}
		}

		const files: DerivativeFile[] = [];
		for (let row = 0; row < rows; row += 1) {
			for (let col = 0; col < cols; col += 1) {
				const bytes = byPosition.get(`${col}-${row}`);
				if (!bytes) {
					throw new InvalidFileContentError(
						`Tile ${col},${row} was not produced for the image`,
					);
				}
				files.push({
					key: tileStorageKey(storageKey, col, row),
					data: bytes,
					contentType: DERIVATIVE_CONTENT_TYPE,
				});
			}
		}
		return files;
	}

	private tooLarge(): ImageDimensionsExceededError {
		const megapixels = Math.floor(this.maxInputPixels / 1_000_000);
		return new ImageDimensionsExceededError(
			`Image dimensions exceed the maximum of ${megapixels} megapixels`,
		);
	}

	private translate(error: unknown): Error {
		if (
			error instanceof ImageDimensionsExceededError ||
			error instanceof InvalidFileContentError
		) {
			return error;
		}
		const message = error instanceof Error ? error.message : String(error);
		if (/pixel limit/i.test(message)) {
			return this.tooLarge();
		}
		return new InvalidFileContentError(`Image could not be decoded: ${message}`);
	}
}
