import { z } from "zod";
import { mapSceneSize, type MapConfig } from "./config";

export const FOG_EXPLORATION_MAX_EDGE = 512;
export const FOG_EXPLORATION_MAX_RUNS = FOG_EXPLORATION_MAX_EDGE ** 2 + 1;
export const FOG_EXPLORATION_UPLOAD_INTERVAL_MS = 10_000;

/** 不含留白，每 8 场景像素采样一格。超出 512 格时等比缩小，尺寸向上取整。 */
export function fogExplorationResolution(map: MapConfig): { width: number; height: number } {
	const { width, height } = mapSceneSize(map);
	const step = Math.max(8, Math.max(width, height) / FOG_EXPLORATION_MAX_EDGE);
	return { width: Math.ceil(width / step), height: Math.ceil(height / step) };
}

const Edge = z.number().int().min(1).max(FOG_EXPLORATION_MAX_EDGE);
const Dimensions = z.object({ width: Edge, height: Edge });
const Revision = z.object({
	scene: z.number().int().nonnegative(),
	user: z.number().int().nonnegative(),
});

/**
 * 行优先，从场景左上角开始。不为每行重启计数。
 * runs 交替记录未探索、已探索的连续格数；第一段可为 0，其他段必须为正。
 */
const Encoding = z.object({
	format: z.literal("rle-v1"),
	runs: z.array(z.number().int().min(0).max(FOG_EXPLORATION_MAX_EDGE ** 2))
		.min(1).max(FOG_EXPLORATION_MAX_RUNS),
});

export const FogExplorationUpload = Dimensions.extend({
	...Encoding.shape,
	revision: Revision,
}).strict().refine(
	({ width, height, runs }) => {
		let size = 0;
		for (let i = 0; i < runs.length; i++) {
			const run = runs[i]!;
			if (i > 0 && run === 0) return false;
			size += run;
		}
		return size === width * height;
	},
	{ path: ["runs"], message: "RLE runs must cover exactly width × height cells" },
);
export type FogExplorationUpload = z.infer<typeof FogExplorationUpload>;

export const FogExplorationSnapshot = Dimensions.extend({
	revision: Revision,
	bitmap: Encoding.nullable(),
});
export type FogExplorationSnapshot = z.infer<typeof FogExplorationSnapshot>;

export const FogExplorationResetQuery = z.object({
	userId: z.string().min(1).max(64).optional(),
}).strict();

export const FogExplorationResetMessage = z.object({
	sceneId: z.string().min(1).max(64),
});
export type FogExplorationResetMessage = z.infer<typeof FogExplorationResetMessage>;
