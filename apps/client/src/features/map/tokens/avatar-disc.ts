import { Mesh, MeshGeometry, type Texture } from "pixi.js";

/** 头像圆盘的边数：够圆（半径 ≤ 数百像素时肉眼看不出棱角），且顶点数 ≤ 100 才能被 Pixi 合批 */
export const DISC_SEGMENTS = 48;

export interface DiscGeometryInput {
	/** 椭圆半径（token 局部坐标，原点在圆心） */
	rx: number;
	ry: number;
	/** 头像按「cover」铺满 token 后的像素尺寸（纹理尺寸 × 缩放） */
	coverWidth: number;
	coverHeight: number;
	segments?: number;
}

export interface DiscGeometryData {
	positions: Float32Array;
	uvs: Float32Array;
	indices: Uint32Array;
}

/**
 * 椭圆圆盘的三角扇：顶点 0 为圆心，其后是圆周。UV 按「cover」把纹理中心对准圆心，
 * 因此头像被裁成椭圆，不需要模板遮罩（遮罩会打断批处理、每个 token 多一次模板状态切换）。
 * 纯函数，不依赖 Pixi 运行时，可单测。
 */
export function buildDiscGeometry(input: DiscGeometryInput): DiscGeometryData {
	const segments = input.segments ?? DISC_SEGMENTS;
	const vertexCount = segments + 1;
	const positions = new Float32Array(vertexCount * 2);
	const uvs = new Float32Array(vertexCount * 2);
	const indices = new Uint32Array(segments * 3);
	const width = Math.max(1e-6, input.coverWidth);
	const height = Math.max(1e-6, input.coverHeight);
	uvs[0] = 0.5;
	uvs[1] = 0.5;
	for (let i = 0; i < segments; i += 1) {
		const angle = (i / segments) * Math.PI * 2;
		const x = Math.cos(angle) * input.rx;
		const y = Math.sin(angle) * input.ry;
		const v = (i + 1) * 2;
		positions[v] = x;
		positions[v + 1] = y;
		uvs[v] = 0.5 + x / width;
		uvs[v + 1] = 0.5 + y / height;
		indices[i * 3] = 0;
		indices[i * 3 + 1] = i + 1;
		indices[i * 3 + 2] = ((i + 1) % segments) + 1;
	}
	return { positions, uvs, indices };
}

/** 「cover」缩放：纹理按比例放大到恰好盖住 token 的宽高 */
export function coverSize(
	target: { width: number; height: number },
	texture: { width: number; height: number },
): { width: number; height: number } {
	if (texture.width <= 0 || texture.height <= 0) {
		return { width: target.width, height: target.height };
	}
	const scale = Math.max(
		target.width / texture.width,
		target.height / texture.height,
	);
	return { width: texture.width * scale, height: texture.height * scale };
}

/**
 * 被裁成椭圆的头像：一个 `Mesh`，几何由 `buildDiscGeometry` 生成。顶点数固定，重绘只改缓冲区
 * 内容，不重建几何。同一张纹理的多个圆盘会被 Pixi 合进同一次绘制。
 */
export class AvatarDisc {
	readonly mesh: Mesh;
	private readonly geometry: MeshGeometry;

	constructor() {
		const data = buildDiscGeometry({ rx: 1, ry: 1, coverWidth: 2, coverHeight: 2 });
		this.geometry = new MeshGeometry({
			positions: data.positions,
			uvs: data.uvs,
			indices: data.indices,
		});
		this.mesh = new Mesh({ geometry: this.geometry });
		this.mesh.eventMode = "none";
		this.mesh.visible = false;
	}

	/** 摆放到新的尺寸与纹理；`texture` 为空时隐藏 */
	update(
		texture: Texture | null,
		size: { width: number; height: number },
		inset: number,
	): void {
		if (!texture) {
			this.mesh.visible = false;
			return;
		}
		const cover = coverSize(size, texture);
		const data = buildDiscGeometry({
			rx: Math.max(1, size.width / 2 - inset),
			ry: Math.max(1, size.height / 2 - inset),
			coverWidth: cover.width,
			coverHeight: cover.height,
		});
		this.geometry.positions = data.positions;
		this.geometry.uvs = data.uvs;
		this.mesh.texture = texture;
		this.mesh.visible = true;
	}

	destroy(): void {
		this.mesh.destroy();
		this.geometry.destroy(true);
	}
}
