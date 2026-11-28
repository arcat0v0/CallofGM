import { describe, expect, test } from "bun:test";
import {
	buildDiscGeometry,
	coverSize,
	DISC_SEGMENTS,
} from "../src/features/map/tokens/avatar-disc";

describe("buildDiscGeometry", () => {
	test("is a triangle fan around the centre vertex", () => {
		const { positions, uvs, indices } = buildDiscGeometry({
			rx: 50,
			ry: 50,
			coverWidth: 100,
			coverHeight: 100,
			segments: 8,
		});
		expect(positions.length).toBe(9 * 2);
		expect(uvs.length).toBe(9 * 2);
		expect(indices.length).toBe(8 * 3);
		expect([positions[0], positions[1]]).toEqual([0, 0]);
		expect([uvs[0], uvs[1]]).toEqual([0.5, 0.5]);
		// 每个三角形都以圆心为公共顶点，最后一块回到第一个圆周点
		for (let i = 0; i < 8; i++) {
			expect(indices[i * 3]).toBe(0);
		}
		expect(indices[8 * 3 - 1]).toBe(1);
	});

	test("maps the rim onto the cover rectangle", () => {
		const { positions, uvs } = buildDiscGeometry({
			rx: 50,
			ry: 50,
			coverWidth: 200,
			coverHeight: 100,
			segments: 4,
		});
		// 第一个圆周点在 (rx, 0)：横向只占覆盖宽度的 1/4，纵向居中
		expect(positions[2]).toBeCloseTo(50);
		expect(positions[3]).toBeCloseTo(0);
		expect(uvs[2]).toBeCloseTo(0.5 + 50 / 200);
		expect(uvs[3]).toBeCloseTo(0.5);
		// 第二个点在 (0, ry)：纵向占覆盖高度的一半，正好到纹理边缘
		expect(uvs[5]).toBeCloseTo(1);
	});

	test("an ellipse keeps independent radii", () => {
		const { positions } = buildDiscGeometry({
			rx: 80,
			ry: 20,
			coverWidth: 160,
			coverHeight: 160,
			segments: 4,
		});
		expect(positions[2]).toBeCloseTo(80);
		expect(positions[5]).toBeCloseTo(20);
	});

	test("default segment count stays within the batching vertex limit", () => {
		const { positions } = buildDiscGeometry({
			rx: 1,
			ry: 1,
			coverWidth: 2,
			coverHeight: 2,
		});
		expect(positions.length / 2).toBe(DISC_SEGMENTS + 1);
		expect(positions.length / 2).toBeLessThanOrEqual(100);
	});
});

describe("coverSize", () => {
	test("scales a wide texture up to cover a square token", () => {
		expect(coverSize({ width: 100, height: 100 }, { width: 400, height: 200 })).toEqual({
			width: 200,
			height: 100,
		});
	});

	test("scales a tall texture to cover a wide token", () => {
		expect(coverSize({ width: 200, height: 100 }, { width: 100, height: 300 })).toEqual({
			width: 200,
			height: 600,
		});
	});

	test("falls back to the target size for an empty texture", () => {
		expect(coverSize({ width: 64, height: 64 }, { width: 0, height: 0 })).toEqual({
			width: 64,
			height: 64,
		});
	});
});
