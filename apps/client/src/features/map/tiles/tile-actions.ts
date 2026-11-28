/**
 * 放置贴图的动作（GM）：上传图片，或复用场景里已有的素材；落在当前视野中央。
 * 纯逻辑部分（尺寸、素材收集、输入组装）可单测；上传与读取尺寸是带副作用的薄封装。
 */
import { type MediaAssetMetadata, mapCanvasRect, type SceneDoc } from "@cogm/shared";
import { mediaMetaUrl } from "@/lib/api";
import { uploadMediaAsset } from "@/lib/media-upload";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapSession } from "../map-session";
import type { SceneDocCreateInput } from "../store/scene-doc-store";
import type { TileSettings } from "../scene-tools/settings";
import { initialTileSize, moveTile } from "./tile-geometry";

/** 取不到原图尺寸时的占位边长（像素） */
const FALLBACK_NATURAL_SIZE = 256;
/** 「复用场景素材」最多列出的条数 */
export const MAX_REUSABLE_ASSETS = 24;

/** 场景里已出现过的贴图 / token 图片（去重，保持首次出现的顺序） */
export function collectSceneAssets(
	tiles: readonly Pick<SceneDoc<"tiles">, "img">[],
	tokens: readonly Pick<SceneDoc<"tokens">, "img">[],
	limit = MAX_REUSABLE_ASSETS,
): string[] {
	const seen = new Set<string>();
	for (const doc of [...tiles, ...tokens]) {
		if (doc.img && !seen.has(doc.img)) {
			seen.add(doc.img);
		}
	}
	return [...seen].slice(0, limit);
}

export function buildTileInput(
	assetId: string,
	box: { x: number; y: number; width: number; height: number },
	settings: Pick<TileSettings, "layer" | "roof" | "occlusionAlpha" | "hidden">,
): SceneDocCreateInput<"tiles"> {
	const overhead = settings.layer === "overhead";
	return {
		img: assetId,
		x: box.x,
		y: box.y,
		width: box.width,
		height: box.height,
		layer: settings.layer,
		// 屋顶只对 overhead 层有意义
		roof: overhead && settings.roof,
		occlusionAlpha: settings.occlusionAlpha,
		...(settings.hidden ? { hidden: true } : {}),
	};
}

async function decodeSize(file: Blob): Promise<{ width: number; height: number }> {
	if (typeof createImageBitmap === "function") {
		const bitmap = await createImageBitmap(file);
		const size = { width: bitmap.width, height: bitmap.height };
		bitmap.close();
		return size;
	}
	const url = URL.createObjectURL(file);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		return { width: image.naturalWidth, height: image.naturalHeight };
	} finally {
		URL.revokeObjectURL(url);
	}
}

async function assetSize(assetId: string): Promise<{ width: number; height: number }> {
	try {
		const response = await fetch(mediaMetaUrl(assetId), { credentials: "include" });
		if (response.ok) {
			const meta = (await response.json()) as MediaAssetMetadata;
			if (meta.width && meta.height) {
				return { width: meta.width, height: meta.height };
			}
		}
	} catch {
		// 读不到尺寸就用占位尺寸
	}
	return { width: FALLBACK_NATURAL_SIZE, height: FALLBACK_NATURAL_SIZE };
}

/** 把一张素材作为新贴图放在视野中央，并选中它；返回新贴图 id */
export async function placeTile(
	session: MapSession,
	assetId: string,
	natural: { width: number; height: number },
): Promise<string | null> {
	const { engine, store, sceneTools } = session;
	const info = engine.viewInfo();
	const grid = gridFromConfig(engine.config.grid);
	const size = initialTileSize(natural, info.visible, grid.size);
	const center = info.view.center;
	const snapped = moveTile(
		{
			x: center.x - size.width / 2,
			y: center.y - size.height / 2,
			...size,
			rotation: 0,
		},
		{ x: 0, y: 0 },
		sceneTools.tile.snap ? grid : null,
	);
	// 不要放到画布之外
	const canvas = mapCanvasRect(engine.config);
	const x = Math.min(Math.max(snapped.x, canvas.x), canvas.x + canvas.width - size.width);
	const y = Math.min(Math.max(snapped.y, canvas.y), canvas.y + canvas.height - size.height);
	const [id] = await store.create("tiles", [
		buildTileInput(assetId, { x, y, ...size }, sceneTools.tile),
	]);
	if (id) {
		sceneTools.tile.update({ selectedId: id });
	}
	return id ?? null;
}

export async function placeTileFromFile(session: MapSession, file: File): Promise<string | null> {
	const [natural, assetId] = await Promise.all([
		decodeSize(file),
		uploadMediaAsset(file, "tile"),
	]);
	return placeTile(session, assetId, natural);
}

export async function placeTileFromAsset(session: MapSession, assetId: string): Promise<string | null> {
	return placeTile(session, assetId, await assetSize(assetId));
}
