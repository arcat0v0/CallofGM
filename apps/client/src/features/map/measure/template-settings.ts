/**
 * 模板放置设置（本机、可观察）：模板工具、渲染器与 React 面板共享同一个实例。
 * 持有当前形状与各项参数（`null` 表示取默认值，默认值依赖场景网格，在使用处解析）、
 * 触屏上待确认的放置点，以及选中的已有模板。
 */
import type { MapGrid, MapPoint } from "@cogm/shared";
import {
	clampTemplateParams,
	DEFAULT_TEMPLATE_ANGLE,
	defaultTemplateDistance,
	defaultTemplateWidth,
	type TemplateParams,
	type TemplateShape,
} from "./template-params";

export interface TemplateSettingsSnapshot {
	shape: TemplateShape;
	distance: number | null;
	angle: number;
	width: number | null;
	direction: number;
	/** `#rrggbb`；`null` 取默认颜色预设 */
	color: string | null;
	/** 触屏上点按放下、等待确认的放置点 */
	pending: MapPoint | null;
	/** 选中的已有模板 id（面板据此改为编辑该模板） */
	selectedId: string | null;
}

type Listener = () => void;

export class TemplateSettings {
	private current: TemplateSettingsSnapshot = {
		shape: "circle",
		distance: null,
		angle: DEFAULT_TEMPLATE_ANGLE,
		width: null,
		direction: 0,
		color: null,
		pending: null,
		selectedId: null,
	};
	private readonly listeners = new Set<Listener>();

	getSnapshot(): TemplateSettingsSnapshot {
		return this.current;
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	patch(partial: Partial<TemplateSettingsSnapshot>): void {
		const changed = (
			Object.keys(partial) as Array<keyof TemplateSettingsSnapshot>
		).some((key) => {
			const next = partial[key];
			const before = this.current[key];
			if (next && before && typeof next === "object" && typeof before === "object") {
				const a = next as MapPoint;
				const b = before as MapPoint;
				return a.x !== b.x || a.y !== b.y;
			}
			return next !== before;
		});
		if (!changed) {
			return;
		}
		this.current = { ...this.current, ...partial };
		for (const listener of [...this.listeners]) {
			listener();
		}
	}

	select(id: string | null): void {
		this.patch({ selectedId: id });
	}

	setPending(point: MapPoint | null): void {
		this.patch({ pending: point });
	}

	/** 解析出带默认值的完整参数；`fallbackColor` 为未指定颜色时使用的 `#rrggbb` */
	resolve(grid: MapGrid, fallbackColor: string): TemplateParams {
		const { shape, distance, angle, width, direction, color } = this.current;
		return clampTemplateParams({
			shape,
			distance: distance ?? defaultTemplateDistance(grid),
			angle,
			width: width ?? defaultTemplateWidth(grid),
			direction,
			color: color ?? fallbackColor,
		});
	}
}
