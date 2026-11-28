import type { MapGrid } from "./grid";
import type { GridOffset, MapPoint, MeasurementPolicy } from "./types";

export const TEMPLATE_SHAPES = ["circle", "cone", "ray", "rect"] as const;
export type TemplateShape = (typeof TEMPLATE_SHAPES)[number];

/** 测量模板的几何参数（与 `templates` 集合文档的字段一致） */
export interface TemplateGeometry {
	shape: TemplateShape;
	x: number;
	y: number;
	/** 场景距离：圆为半径，锥为长度，线为长度，矩形为对角线长度 */
	distance: number;
	/** 锥的张角（度） */
	angle?: number;
	/** 朝向（度，0 指向右，顺时针为正，与屏幕坐标一致） */
	direction: number;
	/** 线的宽度（场景距离） */
	width?: number;
}

export const DEFAULT_CONE_ANGLE = 90;
export const DEFAULT_RAY_WIDTH = 1;

function toRadians(degrees: number): number {
	return (degrees * Math.PI) / 180;
}

function normalizeAngle(degrees: number): number {
	const wrapped = degrees % 360;
	return wrapped < 0 ? wrapped + 360 : wrapped;
}

/** 场景距离换算为像素 */
export function distanceToPixels(grid: Pick<MapGrid, "size" | "distance">, distance: number): number {
	return (distance / grid.distance) * grid.size;
}

/** 模板形状的多边形顶点（像素），圆与锥用折线近似，用于渲染与相交判定 */
export function templatePolygon(
	grid: MapGrid,
	template: TemplateGeometry,
	segments = 48,
): MapPoint[] {
	const length = distanceToPixels(grid, template.distance);
	const origin = { x: template.x, y: template.y };
	const direction = toRadians(template.direction);
	switch (template.shape) {
		case "circle": {
			const points: MapPoint[] = [];
			for (let k = 0; k < segments; k += 1) {
				const a = (k / segments) * Math.PI * 2;
				points.push({
					x: origin.x + length * Math.cos(a),
					y: origin.y + length * Math.sin(a),
				});
			}
			return points;
		}
		case "cone": {
			const angle = toRadians(template.angle ?? DEFAULT_CONE_ANGLE);
			const points: MapPoint[] = [origin];
			const steps = Math.max(2, Math.ceil((segments * angle) / (Math.PI * 2)));
			for (let k = 0; k <= steps; k += 1) {
				const a = direction - angle / 2 + (angle * k) / steps;
				points.push({
					x: origin.x + length * Math.cos(a),
					y: origin.y + length * Math.sin(a),
				});
			}
			return points;
		}
		case "ray": {
			const half =
				distanceToPixels(grid, template.width ?? DEFAULT_RAY_WIDTH) / 2;
			const dx = Math.cos(direction);
			const dy = Math.sin(direction);
			const nx = -dy * half;
			const ny = dx * half;
			const end = { x: origin.x + dx * length, y: origin.y + dy * length };
			return [
				{ x: origin.x + nx, y: origin.y + ny },
				{ x: end.x + nx, y: end.y + ny },
				{ x: end.x - nx, y: end.y - ny },
				{ x: origin.x - nx, y: origin.y - ny },
			];
		}
		case "rect": {
			const end = {
				x: origin.x + length * Math.cos(direction),
				y: origin.y + length * Math.sin(direction),
			};
			return [
				origin,
				{ x: end.x, y: origin.y },
				end,
				{ x: origin.x, y: end.y },
			];
		}
	}
}

/** 点是否在模板形状内（边界视为在内） */
export function templateContainsPoint(
	grid: MapGrid,
	template: TemplateGeometry,
	point: MapPoint,
): boolean {
	const length = distanceToPixels(grid, template.distance);
	const dx = point.x - template.x;
	const dy = point.y - template.y;
	const epsilon = 1e-6;
	switch (template.shape) {
		case "circle":
			return Math.hypot(dx, dy) <= length + epsilon;
		case "cone": {
			const radial = Math.hypot(dx, dy);
			if (radial <= epsilon) {
				return true;
			}
			if (radial > length + epsilon) {
				return false;
			}
			const half = (template.angle ?? DEFAULT_CONE_ANGLE) / 2;
			const pointAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
			let delta = Math.abs(
				normalizeAngle(pointAngle) - normalizeAngle(template.direction),
			);
			if (delta > 180) {
				delta = 360 - delta;
			}
			return delta <= half + 1e-6;
		}
		case "ray": {
			const direction = toRadians(template.direction);
			const along = dx * Math.cos(direction) + dy * Math.sin(direction);
			const across = -dx * Math.sin(direction) + dy * Math.cos(direction);
			const half =
				distanceToPixels(grid, template.width ?? DEFAULT_RAY_WIDTH) / 2;
			return (
				along >= -epsilon &&
				along <= length + epsilon &&
				Math.abs(across) <= half + epsilon
			);
		}
		case "rect": {
			const direction = toRadians(template.direction);
			const ex = length * Math.cos(direction);
			const ey = length * Math.sin(direction);
			const minX = Math.min(0, ex);
			const maxX = Math.max(0, ex);
			const minY = Math.min(0, ey);
			const maxY = Math.max(0, ey);
			return (
				dx >= minX - epsilon &&
				dx <= maxX + epsilon &&
				dy >= minY - epsilon &&
				dy <= maxY + epsilon
			);
		}
	}
}

/**
 * 模板覆盖的格。覆盖判定由规则策略决定：`center` 格心在形状内，`touch` 格心或任一顶点在形状内。
 * 无网格场景没有「格」，返回空数组（调用方改用 `templateContainsPoint` 判定 token 中心）。
 */
export function coveredCells(
	grid: MapGrid,
	template: TemplateGeometry,
	policy: Pick<MeasurementPolicy, "templateCoverage">,
): GridOffset[] {
	if (grid.isGridless) {
		return [];
	}
	const polygon = templatePolygon(grid, template);
	let minX = Number.POSITIVE_INFINITY;
	let minY = Number.POSITIVE_INFINITY;
	let maxX = Number.NEGATIVE_INFINITY;
	let maxY = Number.NEGATIVE_INFINITY;
	for (const p of polygon) {
		minX = Math.min(minX, p.x);
		minY = Math.min(minY, p.y);
		maxX = Math.max(maxX, p.x);
		maxY = Math.max(maxY, p.y);
	}
	// 外扩一格以免漏掉边缘格
	const lo = grid.getOffset({ x: minX - grid.size, y: minY - grid.size });
	const hi = grid.getOffset({ x: maxX + grid.size, y: maxY + grid.size });
	const iMin = Math.min(lo.i, hi.i) - 1;
	const iMax = Math.max(lo.i, hi.i) + 1;
	const jMin = Math.min(lo.j, hi.j) - 1;
	const jMax = Math.max(lo.j, hi.j) + 1;
	const cells: GridOffset[] = [];
	for (let i = iMin; i <= iMax; i += 1) {
		for (let j = jMin; j <= jMax; j += 1) {
			const offset = { i, j };
			const inside =
				templateContainsPoint(grid, template, grid.getCenter(offset)) ||
				(policy.templateCoverage === "touch" &&
					grid
						.getVertices(offset)
						.some((vertex) => templateContainsPoint(grid, template, vertex)));
			if (inside) {
				cells.push(offset);
			}
		}
	}
	return cells;
}

/** 以像素矩形（token 占格）判定被覆盖：token 中心在形状内即视为被覆盖 */
export function tokenCovered(
	grid: MapGrid,
	template: TemplateGeometry,
	token: { x: number; y: number; width: number; height: number },
	policy: Pick<MeasurementPolicy, "templateCoverage">,
): boolean {
	const w = token.width * grid.size;
	const h = token.height * grid.size;
	const center = { x: token.x + w / 2, y: token.y + h / 2 };
	if (templateContainsPoint(grid, template, center)) {
		return true;
	}
	if (policy.templateCoverage !== "touch") {
		return false;
	}
	const corners = [
		{ x: token.x, y: token.y },
		{ x: token.x + w, y: token.y },
		{ x: token.x + w, y: token.y + h },
		{ x: token.x, y: token.y + h },
	];
	return corners.some((corner) => templateContainsPoint(grid, template, corner));
}
