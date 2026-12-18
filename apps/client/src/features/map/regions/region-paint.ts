import type { MapPoint, RegionShape } from "@cogm/shared";
import type { Graphics } from "pixi.js";

export function regionShapeVertices(shape: RegionShape): readonly MapPoint[] {
	if (shape.type === "polygon") {
		return shape.points;
	}
	if (shape.type === "rect") {
		return [
			{ x: shape.x, y: shape.y },
			{ x: shape.x + shape.width, y: shape.y },
			{ x: shape.x + shape.width, y: shape.y + shape.height },
			{ x: shape.x, y: shape.y + shape.height },
		];
	}
	return [
		{ x: shape.x - shape.radiusX, y: shape.y },
		{ x: shape.x, y: shape.y - shape.radiusY },
		{ x: shape.x + shape.radiusX, y: shape.y },
		{ x: shape.x, y: shape.y + shape.radiusY },
	];
}

export function paintRegionShape(
	graphics: Graphics,
	shape: RegionShape,
	active: boolean,
	scale: number,
): void {
	switch (shape.type) {
		case "rect":
			graphics.rect(shape.x, shape.y, shape.width, shape.height);
			break;
		case "ellipse":
			graphics.ellipse(shape.x, shape.y, shape.radiusX, shape.radiusY);
			break;
		case "polygon":
			graphics.poly(
				shape.points.flatMap(({ x, y }) => [x, y]),
				true,
			);
			break;
	}
	graphics
		.fill({ color: 0xc396ff, alpha: active ? 0.3 : 0.15 })
		.stroke({ color: 0xc396ff, width: 2 / scale });
	if (active) {
		for (const point of regionShapeVertices(shape)) {
			graphics.circle(point.x, point.y, 5 / scale).fill(0xffffff);
		}
	}
}
