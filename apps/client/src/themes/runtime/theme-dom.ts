import {
	isSafeThemeTokenValue,
	type ThemeManifest,
	type ThemeTokenRecord,
	themeColorSchemes,
	themeSchemeTokens,
} from "@cogm/shared";
import {
	syncThemeColorMeta,
	THEME_COLOR_OVERRIDE_ATTR,
} from "@/lib/document-scheme";
import { useColorSchemeStore } from "@/stores/color-scheme-store";
import { themeFileUrl } from "./loader";

type Baseline = {
	iconHref: string | null;
};

const TOKEN_STYLE_ATTR = "data-cogm-theme-tokens";

let baseline: Baseline | null = null;
let appliedTokenStyle: HTMLStyleElement | null = null;
let appliedLinks: HTMLLinkElement[] = [];
let appliedIcon: HTMLLinkElement | null = null;

function captureBaseline(): Baseline {
	if (baseline) {
		return baseline;
	}
	const iconLink = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
	baseline = { iconHref: iconLink?.href ?? null };
	return baseline;
}

function declarations(tokens: ThemeTokenRecord): string {
	return Object.entries(tokens)
		.filter(([, value]) => isSafeThemeTokenValue(value))
		.map(([token, value]) => `--color-${token}:${value}`)
		.join(";");
}

/**
 * 主题 token 以 <style> 注入而非 :root 内联样式：内联会压过明暗规则与深色孤岛。
 * 选择器带 [data-cogm-theme]，特异性高于核心 theme.css 的浅色块与孤岛块。
 * 深色 token 同时作用于深色孤岛（舞台等美术层始终取深色）。
 */
export function themeTokenCss(manifest: ThemeManifest): string {
	const light = themeSchemeTokens(manifest, "light");
	const dark = themeSchemeTokens(manifest, "dark");
	const rules: string[] = [];
	if (light && Object.keys(light).length > 0) {
		rules.push(
			`:root[data-cogm-theme][data-scheme="light"]{${declarations(light)}}`,
		);
	}
	if (dark && Object.keys(dark).length > 0) {
		rules.push(
			`:root[data-cogm-theme][data-scheme="dark"],:root[data-cogm-theme] [data-scheme-island="dark"]{${declarations(dark)}}`,
		);
	}
	return rules.join("\n");
}

function clearThemeDom(): void {
	const root = document.documentElement;
	appliedTokenStyle?.remove();
	appliedTokenStyle = null;
	root.removeAttribute("data-cogm-theme");
	root.removeAttribute(THEME_COLOR_OVERRIDE_ATTR);
	for (const link of appliedLinks) {
		link.remove();
	}
	appliedLinks = [];
	const hadIcon = appliedIcon !== null;
	appliedIcon?.remove();
	appliedIcon = null;
	if (hadIcon) {
		const base = captureBaseline();
		if (base.iconHref) {
			const link = document.createElement("link");
			link.rel = "icon";
			link.href = base.iconHref;
			document.head.append(link);
			appliedIcon = link;
		}
	}
}

export function resetThemeDom(): void {
	clearThemeDom();
	useColorSchemeStore.getState().setThemeLock(null);
	syncThemeColorMeta();
}

export function applyThemeDom(manifest: ThemeManifest): void {
	clearThemeDom();
	captureBaseline();
	const root = document.documentElement;
	root.setAttribute("data-cogm-theme", manifest.id);

	const css = themeTokenCss(manifest);
	if (css) {
		const style = document.createElement("style");
		style.setAttribute(TOKEN_STYLE_ATTR, manifest.id);
		style.textContent = css;
		document.head.append(style);
		appliedTokenStyle = style;
	}

	for (const stylePath of manifest.styles) {
		const link = document.createElement("link");
		link.rel = "stylesheet";
		link.href = themeFileUrl(
			manifest.id,
			manifest.version,
			stylePath,
			manifest.assetBaseUrl,
		);
		link.dataset.cogmThemeStyle = manifest.id;
		document.head.append(link);
		appliedLinks.push(link);
	}

	if (manifest.icon) {
		const existing =
			document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
		existing?.remove();
		const link = document.createElement("link");
		link.rel = "icon";
		link.href = themeFileUrl(
			manifest.id,
			manifest.version,
			manifest.icon,
			manifest.assetBaseUrl,
		);
		document.head.append(link);
		appliedIcon = link;
	}

	if (manifest.themeColor) {
		const meta =
			document.querySelector<HTMLMetaElement>('meta[name="theme-color"]') ??
			document.createElement("meta");
		meta.name = "theme-color";
		meta.content = manifest.themeColor;
		if (!meta.isConnected) {
			document.head.append(meta);
		}
		root.setAttribute(THEME_COLOR_OVERRIDE_ATTR, manifest.id);
	}

	// 只支持一种配色的主题锁定明暗；声明了多种配色则交还用户偏好。
	const schemes = themeColorSchemes(manifest);
	const lock = schemes.length === 1 ? (schemes[0] ?? null) : null;
	useColorSchemeStore.getState().setThemeLock(lock);
	if (!manifest.themeColor) {
		syncThemeColorMeta();
	}
}
