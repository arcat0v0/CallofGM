import { MediaAssetMetadata } from "@cogm/shared";
import { ImageSource, Texture, VideoSource } from "pixi.js";
import { mediaMetaUrl } from "@/lib/api";

/** 加载出的纹理及其释放函数（GPU 纹理与位图都要释放） */
export interface LoadedTexture {
	texture: Texture;
	dispose(): void;
}

function abortError(): DOMException {
	return new DOMException("Aborted", "AbortError");
}

async function decodeBlob(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
	if (typeof createImageBitmap === "function") {
		return createImageBitmap(blob);
	}
	const url = URL.createObjectURL(blob);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		return image;
	} finally {
		URL.revokeObjectURL(url);
	}
}

/** 经 fetch 取图并解码为位图纹理；支持取消（视口移走的瓦片、被替换的底图） */
export async function loadImageTexture(
	url: string,
	signal: AbortSignal,
): Promise<LoadedTexture> {
	const response = await fetch(url, { signal, credentials: "include" });
	if (!response.ok) {
		throw new Error(`Failed to load ${url}: HTTP ${response.status}`);
	}
	const blob = await response.blob();
	if (signal.aborted) {
		throw abortError();
	}
	const resource = await decodeBlob(blob);
	if (signal.aborted) {
		if ("close" in resource) {
			resource.close();
		}
		throw abortError();
	}
	const source = new ImageSource({
		resource,
		alphaMode: "premultiply-alpha-on-upload",
	});
	const texture = new Texture({ source });
	return {
		texture,
		dispose: () => {
			texture.destroy(true);
			if ("close" in resource) {
				resource.close();
			}
		},
	};
}

export interface LoadedVideo extends LoadedTexture {
	video: HTMLVideoElement;
	/** 自动播放被浏览器拦截时，下一次用户手势里重试 */
	playOnGesture(target: EventTarget): () => void;
}

/** 视频底图：静音循环的 HTMLVideoElement 纹理，自动播放受阻时等一次手势再播 */
export async function loadVideoTexture(
	url: string,
	options: { updateFps: number },
	signal: AbortSignal,
): Promise<LoadedVideo> {
	if (signal.aborted) {
		throw abortError();
	}
	const video = document.createElement("video");
	video.muted = true;
	video.loop = true;
	video.playsInline = true;
	video.autoplay = true;
	video.crossOrigin = "anonymous";
	video.preload = "auto";
	video.src = url;

	let source: VideoSource | undefined;
	const cleanup = () => {
		video.pause();
		video.removeAttribute("src");
		video.load();
	};
	try {
		await new Promise<void>((resolve, reject) => {
			const listeners = new AbortController();
			const onReady = () => {
				listeners.abort();
				resolve();
			};
			const onError = () => {
				listeners.abort();
				reject(new Error(`Failed to load video ${url}`));
			};
			const onAbort = () => {
				listeners.abort();
				reject(abortError());
			};
			const options = { signal: listeners.signal };
			video.addEventListener("loadeddata", onReady, options);
			video.addEventListener("error", onError, options);
			signal.addEventListener("abort", onAbort, options);
			if (video.readyState >= 2) {
				onReady();
			}
		});
		if (signal.aborted) {
			throw abortError();
		}
		// Pixi 要在 load() 中注册播放事件并开始更新纹理；loadeddata 只保证浏览器解码了首帧。
		const videoSource = new VideoSource({
			resource: video,
			autoLoad: false,
			autoPlay: false,
			updateFPS: options.updateFps,
		});
		source = videoSource;
		await videoSource.load();
		if (signal.aborted) {
			throw abortError();
		}
		const texture = new Texture({ source: videoSource });
		void video.play().catch(() => {
			// 自动播放被拦截：由 playOnGesture 在手势后重试
		});
		return {
			video,
			texture,
			playOnGesture: (target) => {
				const retry = () => {
					if (video.paused) {
						void video.play().catch(() => undefined);
					}
				};
				target.addEventListener("pointerdown", retry);
				return () => target.removeEventListener("pointerdown", retry);
			},
			dispose: () => {
				videoSource.autoUpdate = false;
				texture.destroy(true);
				cleanup();
			},
		};
	} catch (error) {
		if (source) {
			source.autoUpdate = false;
			source.destroy();
		}
		cleanup();
		throw error;
	}
}

const metaCache = new Map<string, Promise<MediaAssetMetadata | null>>();

/**
 * 读取素材元数据（尺寸、派生图、瓦片）。404、网络错误或解析失败一律返回 null，
 * 让调用方降级为整图/预览；失败结果不缓存，下次进入可重试。
 */
export function fetchMediaMeta(
	assetId: string,
	signal?: AbortSignal,
): Promise<MediaAssetMetadata | null> {
	const cached = metaCache.get(assetId);
	if (cached) {
		return cached;
	}
	const request = (async () => {
		try {
			const response = await fetch(mediaMetaUrl(assetId), {
				signal,
				credentials: "include",
			});
			if (!response.ok) {
				return null;
			}
			const parsed = MediaAssetMetadata.safeParse(await response.json());
			return parsed.success ? parsed.data : null;
		} catch {
			return null;
		}
	})();
	metaCache.set(assetId, request);
	void request.then((meta) => {
		if (meta === null) {
			metaCache.delete(assetId);
		}
	});
	return request;
}
