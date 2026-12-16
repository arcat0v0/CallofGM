/**
 * 地图引擎的 CSS 颜色解析：PixiJS 需要 `0xRRGGBB` 数值，而设计 token 是 CSS 变量
 * （含 `color-mix()`、明暗两套取值、深色孤岛）。这里统一从宿主元素的计算样式读取：
 *
 * - 探针元素挂在宿主之内，所以深色孤岛（`[data-scheme-island="dark"]`）里的取值就是画布看到的取值；
 * - `<html data-scheme>` 切换明暗（或孤岛/主题属性变化）时清缓存并通知订阅者，渲染器重新上色；
 * - 解析分两层：纯函数 `parseCssColor` 认识 `#hex` / `rgb()` / `hsl()` / `color(srgb …)`，
 *   其余写法（`oklch()`、`lab()`…）在浏览器里退回到 canvas 归一化。
 */

export interface ResolvedColor {
	/** 0xRRGGBB */
	color: number;
	/** 0..1 */
	alpha: number;
}

/** 解析失败或变量未定义时的兜底（中性灰，避免画出黑块） */
export const FALLBACK_COLOR: ResolvedColor = { color: 0x808080, alpha: 1 };

function clamp01(value: number): number {
	return Math.min(1, Math.max(0, value));
}

function toByte(unit: number): number {
	return Math.round(clamp01(unit) * 255);
}

function pack(r: number, g: number, b: number, alpha = 1): ResolvedColor {
	return { color: (r << 16) | (g << 8) | b, alpha: clamp01(alpha) };
}

/** 分量：`50%` 按百分比、否则按 `scale` 缩放前的数值 */
function component(raw: string, scale: number): number | null {
	const text = raw.trim();
	if (text === "none") {
		return 0;
	}
	const value = Number.parseFloat(text);
	if (!Number.isFinite(value)) {
		return null;
	}
	return text.endsWith("%") ? value / 100 : value / scale;
}

function alphaOf(raw: string | undefined): number | null {
	if (raw === undefined) {
		return 1;
	}
	return component(raw, 1);
}

/** 把 `rgb(1 2 3 / 50%)` / `rgb(1, 2, 3, .5)` 之类的参数拆成 [分量..., alpha?] */
function splitArgs(body: string): string[] {
	return body
		.split(/[\s,/]+/)
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
	const hue = ((h % 360) + 360) % 360;
	const chroma = (1 - Math.abs(2 * l - 1)) * s;
	const x = chroma * (1 - Math.abs(((hue / 60) % 2) - 1));
	const m = l - chroma / 2;
	const sector = Math.floor(hue / 60);
	const [r, g, b] =
		sector === 0
			? [chroma, x, 0]
			: sector === 1
				? [x, chroma, 0]
				: sector === 2
					? [0, chroma, x]
					: sector === 3
						? [0, x, chroma]
						: sector === 4
							? [x, 0, chroma]
							: [chroma, 0, x];
	return [r + m, g + m, b + m];
}

/**
 * 解析常见 CSS 颜色写法；无法确定时返回 null（由调用方退回 canvas 归一化或兜底色）。
 * `getComputedStyle().color` 在 Chromium 里对 `color-mix()` 结果给出 `color(srgb r g b / a)`。
 */
export function parseCssColor(input: string): ResolvedColor | null {
	const text = input.trim().toLowerCase();
	if (text === "") {
		return null;
	}
	if (text === "transparent") {
		return { color: 0, alpha: 0 };
	}
	if (text.startsWith("#")) {
		const hex = text.slice(1);
		if (!/^[0-9a-f]+$/.test(hex)) {
			return null;
		}
		const expand = (value: string) => Number.parseInt(value, 16);
		if (hex.length === 3 || hex.length === 4) {
			const [r, g, b, a] = [...hex].map((digit) => expand(digit + digit));
			return pack(r ?? 0, g ?? 0, b ?? 0, hex.length === 4 ? (a ?? 255) / 255 : 1);
		}
		if (hex.length === 6 || hex.length === 8) {
			return pack(
				expand(hex.slice(0, 2)),
				expand(hex.slice(2, 4)),
				expand(hex.slice(4, 6)),
				hex.length === 8 ? expand(hex.slice(6, 8)) / 255 : 1,
			);
		}
		return null;
	}
	const match = /^([a-z-]+)\(([^)]*)\)$/.exec(text);
	if (!match) {
		return null;
	}
	const fn = match[1] ?? "";
	const args = splitArgs(match[2] ?? "");
	if (fn === "rgb" || fn === "rgba") {
		const channels = args.slice(0, 3).map((arg) => {
			const unit = component(arg, 255);
			return unit === null ? null : toByte(unit);
		});
		const alpha = alphaOf(args[3]);
		if (channels.length < 3 || channels.some((c) => c === null) || alpha === null) {
			return null;
		}
		return pack(channels[0] ?? 0, channels[1] ?? 0, channels[2] ?? 0, alpha);
	}
	if (fn === "hsl" || fn === "hsla") {
		const hue = Number.parseFloat(args[0] ?? "");
		const s = component(args[1] ?? "", 100);
		const l = component(args[2] ?? "", 100);
		const alpha = alphaOf(args[3]);
		if (!Number.isFinite(hue) || s === null || l === null || alpha === null) {
			return null;
		}
		const [r, g, b] = hslToRgb(hue, clamp01(s), clamp01(l));
		return pack(toByte(r), toByte(g), toByte(b), alpha);
	}
	if (fn === "color") {
		if (args[0] !== "srgb") {
			return null;
		}
		const channels = args.slice(1, 4).map((arg) => component(arg, 1));
		const alpha = alphaOf(args[4]);
		if (channels.length < 3 || channels.some((c) => c === null) || alpha === null) {
			return null;
		}
		return pack(
			toByte(channels[0] ?? 0),
			toByte(channels[1] ?? 0),
			toByte(channels[2] ?? 0),
			alpha,
		);
	}
	return null;
}

/**
 * 地图用到的语义颜色（逻辑名 → CSS 变量）。选中 / 目标 / 性情是地图专属 token
 * （`theme.css` 的「战斗地图」分区）；其余直接引用 MD3 颜色角色。
 */
export const MAP_COLOR_VARS = {
	selection: "--color-map-selection",
	target: "--color-map-target",
	/** 回合追踪里当前行动者的 token 高亮 */
	activeTurn: "--color-map-active-turn",
	dispositionFriendly: "--color-map-disposition-friendly",
	dispositionNeutral: "--color-map-disposition-neutral",
	dispositionHostile: "--color-map-disposition-hostile",
	dispositionSecret: "--color-map-disposition-secret",
	/** 名牌 / 资源条的底板与文字 */
	plate: "--color-md-surface-container-highest",
	plateText: "--color-md-on-surface",
	barTrack: "--color-md-surface-container-lowest",
	/** 语义色阶（规则的资源条 / 状态图标只声明 tone） */
	toneDanger: "--color-md-error",
	toneWarning: "--color-md-warning",
	toneSuccess: "--color-md-success",
	toneInfo: "--color-md-secondary",
	toneAccent: "--color-md-primary",
	toneTertiary: "--color-md-tertiary",
	onTone: "--color-md-surface",
} as const;
export type MapColorName = keyof typeof MAP_COLOR_VARS;

const VALUE_PREFIX = "value:";

/**
 * 以宿主元素为作用域解析 CSS 变量颜色。结果缓存，明暗/主题变化后自动失效并通知订阅者。
 */
export class MapColorResolver {
	private readonly cache = new Map<string, ResolvedColor>();
	private readonly listeners = new Set<() => void>();
	private probe: HTMLElement | null = null;
	private observer: MutationObserver | null = null;
	private canvasContext: CanvasRenderingContext2D | null | undefined;

	constructor(private readonly host: HTMLElement) {
		if (typeof MutationObserver !== "undefined") {
			const observer = new MutationObserver(() => this.invalidate());
			// 明暗在 <html data-scheme>；深色孤岛与主题作用域是宿主的祖先，属性变化同样会改变变量取值
			for (
				let node: HTMLElement | null = host;
				node !== null;
				node = node.parentElement
			) {
				observer.observe(node, {
					attributes: true,
					attributeFilter:
						node === node.ownerDocument.documentElement
							? ["data-scheme", "class", "style"]
							: ["data-scheme", "data-scheme-island"],
				});
			}
			this.observer = observer;
		}
	}

	/**
	 * 缓存失效：重新求值已缓存的颜色，只有真的变了才通知订阅者
	 * （观察器会因无关的属性变化触发，不能每次都让渲染器全量重绘）。
	 */
	invalidate(): void {
		const previous = [...this.cache];
		this.cache.clear();
		const changed = previous.some(([key, before]) => {
			const after = key.startsWith(VALUE_PREFIX)
				? this.resolveValue(key.slice(VALUE_PREFIX.length))
				: this.resolveVar(key);
			return after.color !== before.color || after.alpha !== before.alpha;
		});
		if (changed) {
			for (const listener of [...this.listeners]) {
				listener();
			}
		}
	}

	/** 颜色集合发生变化时回调（调用方重新给显示对象上色） */
	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** 解析任意 CSS 变量名（如 `--color-md-primary`） */
	resolveVar(name: string): ResolvedColor {
		const cached = this.cache.get(name);
		if (cached) {
			return cached;
		}
		const resolved = this.read(`var(${name})`, name) ?? FALLBACK_COLOR;
		this.cache.set(name, resolved);
		return resolved;
	}

	/** 解析一个地图语义颜色 */
	get(name: MapColorName): ResolvedColor {
		return this.resolveVar(MAP_COLOR_VARS[name]);
	}

	/** 解析任意 CSS 颜色值（如服务端下发的 `hsl(...)` 席位色），结果按值缓存 */
	resolveValue(value: string): ResolvedColor {
		const key = `${VALUE_PREFIX}${value}`;
		const cached = this.cache.get(key);
		if (cached) {
			return cached;
		}
		const resolved = parseCssColor(value) ?? this.read(value, null) ?? FALLBACK_COLOR;
		this.cache.set(key, resolved);
		return resolved;
	}

	private ensureProbe(): HTMLElement | null {
		if (this.probe?.isConnected) {
			return this.probe;
		}
		if (!this.host.isConnected) {
			return null;
		}
		const probe = document.createElement("span");
		probe.setAttribute("aria-hidden", "true");
		// 同一帧要读取多个颜色。全局减少动态效果的极短过渡也会让读数停在上一个值。
		probe.style.cssText =
			"position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none;transition:none";
		this.host.appendChild(probe);
		this.probe = probe;
		return probe;
	}

	/** `cssValue` 经探针元素求出计算后的 color；`variable` 非空时先确认该变量已定义 */
	private read(cssValue: string, variable: string | null): ResolvedColor | null {
		const probe = this.ensureProbe();
		if (!probe || typeof getComputedStyle !== "function") {
			return null;
		}
		if (variable !== null) {
			const declared = getComputedStyle(probe).getPropertyValue(variable).trim();
			if (declared === "") {
				return null;
			}
		}
		probe.style.color = "";
		probe.style.color = cssValue;
		const computed = getComputedStyle(probe).color;
		return parseCssColor(computed) ?? this.viaCanvas(computed);
	}

	/** `oklch()` / `lab()` 等写法：交给浏览器光栅化后读回像素 */
	private viaCanvas(value: string): ResolvedColor | null {
		if (this.canvasContext === undefined) {
			try {
				this.canvasContext =
					document.createElement("canvas").getContext("2d", {
						willReadFrequently: true,
					}) ?? null;
			} catch {
				this.canvasContext = null;
			}
		}
		const context = this.canvasContext;
		if (!context) {
			return null;
		}
		context.clearRect(0, 0, 1, 1);
		context.fillStyle = "#000";
		context.fillStyle = value;
		context.fillRect(0, 0, 1, 1);
		const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
		return pack(r ?? 0, g ?? 0, b ?? 0, (a ?? 255) / 255);
	}

	dispose(): void {
		this.observer?.disconnect();
		this.observer = null;
		this.probe?.remove();
		this.probe = null;
		this.listeners.clear();
		this.cache.clear();
	}
}
