import { useSyncExternalStore } from "react";

export type ResolvedScheme = "light" | "dark";

/** 主题插件显式声明了 themeColor 时，由 theme-dom 在根节点打此标记，配色切换不覆盖它。 */
export const THEME_COLOR_OVERRIDE_ATTR = "data-cogm-theme-color";

/** 当前生效的明暗：以 <html data-scheme> 为唯一事实来源，缺省为深色。 */
export function readDocumentScheme(): ResolvedScheme {
	return document.documentElement.getAttribute("data-scheme") === "light"
		? "light"
		: "dark";
}

/**
 * 浏览器地址栏颜色跟随当前表面色：从 --color-md-surface 读取，
 * 不在代码里重复 token 值。CSS 尚未生效（读到空值）时保留 index.html 首帧脚本写入的值。
 */
export function syncThemeColorMeta(): void {
	const root = document.documentElement;
	if (root.hasAttribute(THEME_COLOR_OVERRIDE_ATTR)) {
		return;
	}
	const surface = getComputedStyle(root)
		.getPropertyValue("--color-md-surface")
		.trim();
	if (!surface) {
		return;
	}
	let meta = document.querySelector<HTMLMetaElement>(
		'meta[name="theme-color"]',
	);
	if (!meta) {
		meta = document.createElement("meta");
		meta.name = "theme-color";
		document.head.append(meta);
	}
	meta.content = surface;
}

/** 把解析后的明暗写入 <html>：data-scheme、color-scheme 与浏览器主题色。 */
export function applyDocumentScheme(scheme: ResolvedScheme): void {
	const root = document.documentElement;
	root.setAttribute("data-scheme", scheme);
	root.style.colorScheme = scheme;
	syncThemeColorMeta();
}

function subscribe(onChange: () => void): () => void {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-scheme"],
	});
	return () => observer.disconnect();
}

/** 订阅 <html data-scheme>，供不能只靠 CSS token 的第三方组件（如 sonner）使用。 */
export function useDocumentScheme(): ResolvedScheme {
	return useSyncExternalStore(subscribe, readDocumentScheme, () => "dark");
}
