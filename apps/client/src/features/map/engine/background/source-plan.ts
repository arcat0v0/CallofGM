/**
 * 底图加载方案（纯逻辑）：根据媒体元数据与画质档，决定加载原图、2048 预览，
 * 还是「预览打底 + 视口瓦片」。`/meta` 失败或没有瓦片时优雅降级为整图/预览。
 */
import {
	MEDIA_PREVIEW_MAX_PX,
	type MapMediaLayer,
	type MediaAssetMetadata,
} from "@cogm/shared";
import { mediaUrl, mediaVariantUrl } from "@/lib/api";
import type { QualityProfile } from "../quality";
import type { TileSet } from "./tiles";

export type BackgroundPlan =
	| { type: "video"; url: string }
	| { type: "image-full"; url: string }
	| { type: "image-preview"; url: string }
	| {
			type: "image-tiled";
			/** 打底的预览图（无派生时服务端回退原图） */
			previewUrl: string;
			previewSize: { width: number; height: number } | undefined;
			tiles: TileSet;
	  };

export interface PlanInput {
	layer: MapMediaLayer;
	/** `/meta` 的结果；请求失败或旧服务端为 null */
	meta: MediaAssetMetadata | null;
	profile: QualityProfile;
	/** GPU 单边最大纹理尺寸 */
	maxTextureSize: number;
}

export function planBackground(input: PlanInput): BackgroundPlan {
	const { layer, meta, profile, maxTextureSize } = input;
	if (layer.kind === "video") {
		return { type: "video", url: mediaUrl(layer.assetId) ?? "" };
	}
	const previewUrl = mediaVariantUrl(layer.assetId, "preview");
	const tiles = meta?.tiles;
	if (tiles && !profile.previewOnly && profile.maxVisibleTiles > 0) {
		return {
			type: "image-tiled",
			previewUrl,
			previewSize: meta?.variants?.preview,
			tiles,
		};
	}
	const width = meta?.width ?? layer.width;
	const height = meta?.height ?? layer.height;
	if (profile.previewOnly || Math.max(width, height) > maxTextureSize) {
		return { type: "image-preview", url: previewUrl };
	}
	return { type: "image-full", url: mediaUrl(layer.assetId) ?? "" };
}

/** 没有预览尺寸元数据时用于估算预览密度的上限 */
export const FALLBACK_PREVIEW_MAX_PX = MEDIA_PREVIEW_MAX_PX;
