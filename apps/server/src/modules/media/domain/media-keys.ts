import type { MediaAssetMetadata, MediaVariant } from "@cogm/shared";

/**
 * 派生图与瓦片的存储键：在原图 storageKey 后追加后缀，
 * 本地目录与 S3 共用同一规则（本地为扁平文件名，S3 落在同一 `media/` 前缀下）。
 *
 *   <storageKey>.thumb.webp
 *   <storageKey>.preview.webp
 *   <storageKey>.tile-<col>-<row>.webp
 */
export const DERIVATIVE_CONTENT_TYPE = "image/webp";

export function variantKeySuffix(variant: MediaVariant): string {
	return `.${variant}.webp`;
}

export function tileKeySuffix(col: number, row: number): string {
	return `.tile-${col}-${row}.webp`;
}

export function variantStorageKey(
	storageKey: string,
	variant: MediaVariant,
): string {
	return `${storageKey}${variantKeySuffix(variant)}`;
}

export function tileStorageKey(
	storageKey: string,
	col: number,
	row: number,
): string {
	return `${storageKey}${tileKeySuffix(col, row)}`;
}

/** 元数据登记的全部派生后缀（迁移存储、清理文件时按它枚举，不扫描目录） */
export function derivativeKeySuffixes(metadata: MediaAssetMetadata): string[] {
	const suffixes: string[] = [];
	if (metadata.variants?.thumb) suffixes.push(variantKeySuffix("thumb"));
	if (metadata.variants?.preview) suffixes.push(variantKeySuffix("preview"));
	if (metadata.tiles) {
		for (let row = 0; row < metadata.tiles.rows; row += 1) {
			for (let col = 0; col < metadata.tiles.cols; col += 1) {
				suffixes.push(tileKeySuffix(col, row));
			}
		}
	}
	return suffixes;
}

export function derivativeStorageKeys(
	storageKey: string,
	metadata: MediaAssetMetadata,
): string[] {
	return derivativeKeySuffixes(metadata).map(
		(suffix) => `${storageKey}${suffix}`,
	);
}
