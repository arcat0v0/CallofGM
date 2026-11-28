/**
 * 向导读取底图素材尺寸的带副作用部分：先读服务端 `/meta`，图片读不到尺寸时在浏览器里解码。
 * 纯逻辑（元数据与提示的合并）在 `wizard-model.ts`。
 */
import type { MapMediaLayer, MediaAssetMetadata } from "@cogm/shared";
import { mediaMetaUrl, mediaUrl } from "@/lib/api";
import {
	backgroundFromMeta,
	type MediaHints,
	needsBrowserDecode,
} from "./wizard-model";

export type PixelSize = { width: number; height: number };

/** 读取素材元数据；网络 / 权限失败返回 null，由调用方走浏览器回退 */
export async function fetchAssetMeta(
	assetId: string,
	signal?: AbortSignal,
): Promise<MediaAssetMetadata | null> {
	try {
		const response = await fetch(mediaMetaUrl(assetId), {
			credentials: "include",
			signal,
		});
		return response.ok ? ((await response.json()) as MediaAssetMetadata) : null;
	} catch {
		return null;
	}
}

/** 在浏览器里解码图片尺寸（文件或素材地址）；失败返回 null */
export async function decodeImageSize(source: Blob | string): Promise<PixelSize | null> {
	try {
		if (typeof source !== "string" && typeof createImageBitmap === "function") {
			const bitmap = await createImageBitmap(source);
			const size = { width: bitmap.width, height: bitmap.height };
			bitmap.close();
			return size;
		}
		const url = typeof source === "string" ? source : URL.createObjectURL(source);
		try {
			const image = new Image();
			image.src = url;
			await image.decode();
			return { width: image.naturalWidth, height: image.naturalHeight };
		} finally {
			if (typeof source !== "string") {
				URL.revokeObjectURL(url);
			}
		}
	} catch {
		return null;
	}
}

/** 读取本地视频文件的画面尺寸（只加载元数据） */
export function decodeVideoSize(file: Blob): Promise<PixelSize | null> {
	return new Promise((resolve) => {
		const url = URL.createObjectURL(file);
		const video = document.createElement("video");
		const finish = (size: PixelSize | null) => {
			video.removeAttribute("src");
			video.load();
			URL.revokeObjectURL(url);
			resolve(size);
		};
		video.preload = "metadata";
		video.muted = true;
		video.onloadedmetadata = () =>
			finish(
				video.videoWidth > 0 && video.videoHeight > 0
					? { width: video.videoWidth, height: video.videoHeight }
					: null,
			);
		video.onerror = () => finish(null);
		video.src = url;
	});
}

export function fileMediaKind(file: Pick<Blob, "type">): "image" | "video" | null {
	if (file.type.startsWith("image/")) {
		return "image";
	}
	if (file.type.startsWith("video/")) {
		return "video";
	}
	return null;
}

/**
 * 读取一个素材作为底图：`/meta` 优先；图片没有尺寸时在浏览器里解码（上传的文件用本地文件，
 * 复用的素材用素材地址）；本地视频文件的尺寸来自视频元数据。仍无法确定时返回 null。
 */
export async function readBackgroundLayer(
	assetId: string,
	options: { file?: File; knownKind?: "image" | "video" | null; signal?: AbortSignal } = {},
): Promise<MapMediaLayer | null> {
	const meta = await fetchAssetMeta(assetId, options.signal);
	const kind =
		meta?.kind === "image" || meta?.kind === "video"
			? meta.kind
			: (options.knownKind ?? (options.file ? fileMediaKind(options.file) : null));
	const hints: MediaHints = { kind };
	if (needsBrowserDecode(meta, kind)) {
		hints.size = options.file
			? await decodeImageSize(options.file)
			: await decodeImageSize(mediaUrl(assetId) ?? "");
	} else if (kind === "video" && !(meta?.width && meta?.height) && options.file) {
		hints.size = await decodeVideoSize(options.file);
	}
	return backgroundFromMeta(assetId, meta, hints);
}
