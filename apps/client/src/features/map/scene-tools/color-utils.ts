/**
 * 文档里的 `#rrggbb` 颜色与 Pixi 的 0xRRGGBB 互转（纯函数）。
 * 文档颜色是用户数据，不属于设计 token；主题色一律经 `engine.colors` 解析。
 */
import type { ResolvedColor } from "../engine/colors";

const HEX = /^#([0-9a-fA-F]{6})$/;

/** `#rrggbb` → 0xRRGGBB；格式不对时返回 `fallback` */
export function hexToNumber(hex: string, fallback = 0xffffff): number {
	const match = HEX.exec(hex);
	return match ? Number.parseInt(match[1] as string, 16) : fallback;
}

export function numberToHex(color: number): string {
	return `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** 主题色（已解析）→ 文档用的 `#rrggbb`（丢弃 alpha） */
export function resolvedToHex(resolved: ResolvedColor): string {
	return numberToHex(resolved.color);
}

/** 绘图 / 选取工具可选的色板：全部取自主题变量，选中后写成 `#rrggbb` 存进文档 */
export const SWATCH_VARS = [
	"--color-md-on-surface",
	"--color-md-primary",
	"--color-md-secondary",
	"--color-md-tertiary",
	"--color-md-error",
	"--color-md-success",
	"--color-md-warning",
] as const;
