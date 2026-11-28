import { Graphics } from "pixi.js";

/**
 * 创建始终参与合批的 `Graphics`。
 *
 * Pixi 默认只合批顶点数小于 200 的图形；稍大一点的 token 环（椭圆描边）就会超限，变成每个 Graphics
 * 一次独立绘制（外加着色器与状态切换），200 个 token 就是上百次绘制。强制合批后，同一帧里相邻的
 * 小图形共用一次绘制。只用于形状有界的小图形（token、笔记、图标），不要用于网格线、迷雾这类大几何。
 */
export function batchedGraphics(label?: string): Graphics {
	const graphics = new Graphics(label === undefined ? undefined : { label });
	graphics.context.batchMode = "batch";
	return graphics;
}
