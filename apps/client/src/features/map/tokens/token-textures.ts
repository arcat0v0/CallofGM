import type { Texture } from "pixi.js";
import type { MediaVariant } from "@cogm/shared";
import { mediaVariantUrl } from "@/lib/api";
import { type LoadedTexture, loadImageTexture } from "../engine/background/texture-loader";

interface Entry {
	refs: number;
	abort: AbortController;
	loaded: LoadedTexture | null;
	failed: boolean;
	waiters: Set<(texture: Texture | null) => void>;
}

/**
 * token 图片纹理缓存（按素材 id 引用计数）：多个 token 共用同一张图时只加载一次，
 * 最后一个使用者释放后销毁 GPU 纹理。默认加载 512px 缩略图（服务端无派生时回退原图）；
 * 贴图等需要更高清晰度的使用者传 `"preview"`（2048px）。
 */
export class TokenTextureCache {
	private readonly entries = new Map<string, Entry>();
	private destroyed = false;

	constructor(
		private readonly variant: MediaVariant = "thumb",
		/** 任一纹理加载完成 / 失败后调用：这发生在网络回调里，引擎需要被告知重绘 */
		private readonly onChange: () => void = () => undefined,
	) {}

	/** 获取纹理；已加载时同步回调。返回释放函数。加载失败回调 null（调用方显示占位）。 */
	acquire(assetId: string, onReady: (texture: Texture | null) => void): () => void {
		if (this.destroyed) {
			return () => undefined;
		}
		let entry = this.entries.get(assetId);
		if (!entry) {
			entry = this.start(assetId);
		}
		entry.refs += 1;
		if (entry.loaded) {
			onReady(entry.loaded.texture);
		} else if (entry.failed) {
			onReady(null);
		} else {
			entry.waiters.add(onReady);
		}
		let released = false;
		return () => {
			if (released) {
				return;
			}
			released = true;
			const current = this.entries.get(assetId);
			if (!current) {
				return;
			}
			current.waiters.delete(onReady);
			current.refs -= 1;
			if (current.refs <= 0) {
				this.entries.delete(assetId);
				current.abort.abort();
				current.loaded?.dispose();
			}
		};
	}

	private start(assetId: string): Entry {
		const entry: Entry = {
			refs: 0,
			abort: new AbortController(),
			loaded: null,
			failed: false,
			waiters: new Set(),
		};
		this.entries.set(assetId, entry);
		void loadImageTexture(mediaVariantUrl(assetId, this.variant), entry.abort.signal).then(
			(loaded) => {
				if (entry.abort.signal.aborted || this.destroyed) {
					loaded.dispose();
					return;
				}
				// 缩小显示（远景）时用 mipmap 抑制锯齿
				loaded.texture.source.autoGenerateMipmaps = true;
				entry.loaded = loaded;
				for (const waiter of [...entry.waiters]) {
					waiter(loaded.texture);
				}
				entry.waiters.clear();
				this.onChange();
			},
			() => {
				if (entry.abort.signal.aborted) {
					return;
				}
				entry.failed = true;
				// 失败不缓存：下次进入可重试
				if (this.entries.get(assetId) === entry) {
					this.entries.delete(assetId);
				}
				for (const waiter of [...entry.waiters]) {
					waiter(null);
				}
				entry.waiters.clear();
				this.onChange();
			},
		);
		return entry;
	}

	destroy(): void {
		this.destroyed = true;
		for (const entry of this.entries.values()) {
			entry.abort.abort();
			entry.loaded?.dispose();
			entry.waiters.clear();
		}
		this.entries.clear();
	}
}
