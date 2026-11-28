/**
 * 手动迷雾的操作序列语义（纯逻辑）。
 *
 * 场景启用迷雾后默认整张被遮住；`fogReveals`（按 `sort` 的顺序）是一串「揭开 / 遮蔽」多边形，
 * 后面的操作覆盖前面的：某点最终是否被揭开，取决于**最后一个包含它的操作**。
 * 渲染时按同样的顺序往遮罩纹理上「擦除 / 涂回」，因此这里的判定与画面一致，可单测。
 */
import type { MapPoint, SceneDoc } from "@cogm/shared";
import { pointInPolygon } from "../geometry";

export interface FogOp {
	id: string;
	mode: "reveal" | "hide";
	polygon: readonly number[];
}

export function fogOpsFromDocs(docs: readonly SceneDoc<"fogReveals">[]): FogOp[] {
	return docs.map((doc) => ({ id: doc.id, mode: doc.mode, polygon: doc.polygon }));
}

/**
 * 去掉不影响结果的操作：开头的「遮蔽」落在本来就被遮住的区域上，什么都不改变。
 * 其余操作保持原有顺序（顺序即语义）。
 */
export function effectiveFogOps(ops: readonly FogOp[]): FogOp[] {
	const firstReveal = ops.findIndex((op) => op.mode === "reveal");
	return firstReveal === -1 ? [] : ops.slice(firstReveal);
}

/** 某点最终是否被揭开：最后一个包含它的操作决定；没有任何操作包含它则保持遮住 */
export function isRevealed(ops: readonly FogOp[], point: MapPoint): boolean {
	for (let index = ops.length - 1; index >= 0; index -= 1) {
		const op = ops[index] as FogOp;
		if (pointInPolygon(point, op.polygon)) {
			return op.mode === "reveal";
		}
	}
	return false;
}

/** 渲染计划中的一步：把多边形（已换算到遮罩纹理的像素坐标）以揭开 / 遮蔽的方式画上去 */
export interface FogDrawStep {
	mode: "reveal" | "hide";
	/** 遮罩纹理坐标系下的扁平顶点 */
	polygon: number[];
}

/**
 * 生成遮罩的绘制步骤：场景坐标 → 遮罩纹理坐标（平移 `-origin`，再乘 `scale`）。
 * 遮罩纹理从整张遮住开始，`reveal` 擦除、`hide` 涂回。
 */
export function buildFogDrawPlan(
	ops: readonly FogOp[],
	origin: MapPoint,
	scale: number,
): FogDrawStep[] {
	return effectiveFogOps(ops).map((op) => {
		const polygon: number[] = [];
		for (let index = 0; index + 1 < op.polygon.length; index += 2) {
			polygon.push(
				((op.polygon[index] as number) - origin.x) * scale,
				((op.polygon[index + 1] as number) - origin.y) * scale,
			);
		}
		return { mode: op.mode, polygon };
	});
}

/**
 * 遮罩纹理的缩放：画布的长边不超过 `maxSize` 像素（受 GPU 纹理上限与画质档约束），
 * 小画布不放大（遮罩边缘本来就是几何边，放大只浪费显存）。
 */
export function fogMaskScale(
	canvas: { width: number; height: number },
	maxSize: number,
): number {
	const longest = Math.max(canvas.width, canvas.height, 1);
	return Math.min(1, maxSize / longest);
}

/** GM 看到的迷雾透明度（半透明，能看到遮罩下的内容）；玩家恒为不透明 */
export const FOG_GM_ALPHA = 0.5;

export function fogAlpha(isGm: boolean): number {
	return isGm ? FOG_GM_ALPHA : 1;
}
