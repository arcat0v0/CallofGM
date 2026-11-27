import type { LucideIcon } from "lucide-react";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { Texture } from "pixi.js";

const ICON_PX = 64;

/** 把 lucide 图标渲染成白色线稿的 SVG 字符串（颜色由 Pixi 的 tint 决定，明暗切换不用重绘） */
function iconMarkup(icon: LucideIcon): string {
	const host = document.createElement("div");
	const root = createRoot(host);
	try {
		flushSync(() => {
			root.render(
				createElement(icon, { size: ICON_PX, color: "#ffffff", strokeWidth: 2.4 }),
			);
		});
		return host.innerHTML;
	} finally {
		root.unmount();
	}
}

async function rasterize(icon: LucideIcon): Promise<Texture | null> {
	const markup = iconMarkup(icon);
	if (!markup.includes("<svg")) {
		return null;
	}
	const image = new Image();
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = ICON_PX;
	canvas.height = ICON_PX;
	canvas.getContext("2d")?.drawImage(image, 0, 0, ICON_PX, ICON_PX);
	return Texture.from(canvas);
}

/**
 * 状态图标图集：把规则提供的 lucide 图标光栅化为 Pixi 纹理（每个图标一次）。
 * 每个引擎实例各持一份，随渲染器销毁（纹理绑定 WebGL 上下文）。
 */
export class StatusIconAtlas {
	private readonly textures = new Map<LucideIcon, Texture | null>();
	private readonly pending = new Map<LucideIcon, Promise<void>>();
	private destroyed = false;

	/** `onReady`：任一图标光栅化完成后调用（渲染器据此重绘状态行） */
	constructor(private readonly onReady: () => void) {}

	isReady(icon: LucideIcon): boolean {
		return this.textures.get(icon) != null;
	}

	/** 已就绪返回纹理，否则开始加载并返回 null */
	get(icon: LucideIcon): Texture | null {
		if (this.textures.has(icon)) {
			return this.textures.get(icon) ?? null;
		}
		if (!this.pending.has(icon)) {
			const task = rasterize(icon)
				.catch(() => null)
				.then((texture) => {
					this.pending.delete(icon);
					if (this.destroyed) {
						texture?.destroy(true);
						return;
					}
					this.textures.set(icon, texture);
					this.onReady();
				});
			this.pending.set(icon, task);
		}
		return null;
	}

	destroy(): void {
		this.destroyed = true;
		for (const texture of this.textures.values()) {
			texture?.destroy(true);
		}
		this.textures.clear();
	}
}
