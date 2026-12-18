import { regionContainsPoint, type MapPoint, type RegionShape } from "@cogm/shared";
import { Graphics } from "pixi.js";
import type { MapEngine } from "../engine/map-engine";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapPointerEvent, MapTool, MapToolContext } from "../engine/tools";
import { distance, snapWallPoint } from "../edit/edit-model";
import { editError } from "../edit/edit-tool";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import { paintRegionShape, regionShapeVertices } from "./region-paint";

type ShapeKind = RegionShape["type"];
type State = { snap: "vertex" | "center"; kind: ShapeKind; mode: "draw" | "select"; selected: string | null; points: readonly MapPoint[] };
function settings() {
	let value: State = { snap: "vertex", kind: "rect", mode: "draw", selected: null, points: [] };
	const listeners = new Set<() => void>();
	return {
		get: () => value,
		set: (patch: Partial<State>) => { value = { ...value, ...patch }; listeners.forEach((notify) => notify()); },
		subscribe: (notify: () => void) => { listeners.add(notify); return () => { listeners.delete(notify); }; },
	};
}
const scenes = new WeakMap<MapEngine, ReturnType<typeof settings>>();
export function regionSettings(engine: MapEngine) {
	let existing = scenes.get(engine);
	if (!existing) { existing = settings(); scenes.set(engine, existing); }
	return existing;
}

export function regionShape(kind: ShapeKind, a: MapPoint, b: MapPoint): RegionShape | null {
	const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
	if (width < 1 || height < 1 || kind === "polygon") return null;
	return kind === "rect" ? { type: kind, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height }
		: { type: kind, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, radiusX: width / 2, radiusY: height / 2 };
}

export function finishRegion(engine: MapEngine, store: MapToolContext["store"]): void {
	const settings = regionSettings(engine);
	const { points } = settings.get();
	if (points.length < 3) return;
	settings.set({ points: [] });
	void store.create("regions", [{ shapes: [{ type: "polygon", points }] }])
		.then(([selected]) => settings.set({ selected })).catch(editError);
}

function updateVertex(shape: RegionShape, index: number, end: MapPoint): RegionShape {
	if (shape.type === "polygon") return { ...shape, points: shape.points.map((point, i) => i === index ? end : point) };
	if (shape.type === "rect") return regionShape("rect", regionShapeVertices(shape)[(index + 2) % 4]!, end) ?? shape;
	return index % 2 === 0 ? { ...shape, radiusX: Math.max(1, Math.abs(end.x - shape.x)) }
		: { ...shape, radiusY: Math.max(1, Math.abs(end.y - shape.y)) };
}

export class RegionTool implements MapTool {
	private readonly state;
	private readonly graphics = new Graphics();
	private readonly off: Array<() => void> = [];
	private press: MapPoint | undefined;
	private rawPress: MapPoint | undefined;
	private hover: MapPoint | undefined;

	constructor(
		private readonly ctx: MapToolContext,
		private readonly elements?: SelectableElements,
	) { this.state = regionSettings(ctx.engine); }

	activate(): void {
		const { engine, store } = this.ctx;
		engine.layer("controls").addChild(this.graphics);
		this.off.push(this.state.subscribe(this.paint), store.subscribe((change) => {
			if (change.type === "reset") this.state.set({ selected: null, points: [] });
			if (change.type !== "docs" || change.collection === "regions") this.paint();
		}), engine.events.on("viewport", this.paint));
		this.paint();
	}
	destroy(): void {
		this.state.set({ selected: null, points: [] });
		this.off.forEach((off) => off());
		this.graphics.destroy();
	}
	private finish() { this.press = undefined; this.rawPress = undefined; finishRegion(this.ctx.engine, this.ctx.store); }

	private paint = () => {
		const { store, engine } = this.ctx;
		const { selected, points, kind, mode } = this.state.get();
		this.graphics.clear();
		if (store.permissions.isGm) {
			const scale = engine.getView().scale;
			for (const region of store.getDocs("regions")) for (const shape of region.shapes) {
				paintRegionShape(this.graphics, shape, selected === region.id, scale);
			}
			if (mode === "draw" && kind !== "polygon" && this.press && this.hover) {
				const shape = regionShape(kind, this.press, this.hover);
				if (shape) paintRegionShape(this.graphics, shape, true, scale);
			}
			if (points.length) {
				this.graphics.moveTo(points[0]!.x, points[0]!.y);
				for (const point of points.slice(1)) this.graphics.lineTo(point.x, point.y);
				if (this.hover) this.graphics.lineTo(this.hover.x, this.hover.y);
				this.graphics.stroke({ width: 2 / scale, color: 0xffffff });
			}
		}
		engine.invalidate();
	};

	private snap(event: MapPointerEvent): MapPoint {
		const { engine, store } = this.ctx;
		const grid = gridFromConfig(engine.config.grid);
		return snapWallPoint(event.world, store.getDocs("walls"), (point) => grid.snap(point, this.state.get().snap),
			14 / engine.getView().scale, event.ctrlKey || event.metaKey);
	}

	onPointerDown(event: MapPointerEvent): boolean {
		if (!this.ctx.store.permissions.isGm) return false;
		if (event.button !== 0 || !event.isPrimary) return false;
		this.rawPress = event.world;
		this.press = this.snap(event);
		this.hover = this.press;
		return true;
	}
	onPointerMove(event: MapPointerEvent): void {
		if (!this.press && (this.state.get().points.length === 0 || (event.buttons & 6) !== 0)) return;
		this.hover = this.snap(event);
		this.paint();
	}
	onPointerUp(event: MapPointerEvent): void {
		const start = this.press;
		const rawStart = this.rawPress ?? start;
		this.press = undefined;
		this.rawPress = undefined;
		if (!start || !this.ctx.store.permissions.isGm) return;
		const end = this.snap(event);
		const { mode, kind, points, selected } = this.state.get();
		const { store, engine } = this.ctx;
		if (mode === "select") {
			if (this.elements && rawStart) {
				const picked = this.elements.pick(event.world);
				if (picked && distance(rawStart, event.world) <= 2 / engine.getView().scale) {
					applyElementSelection(engine, this.elements, picked);
					return;
				}
			}
			const region = selected ? store.getDoc("regions", selected) : undefined;
			if (region && distance(start, end) > 0) {
				const reach = 14 / engine.getView().scale;
				const dx = end.x - start.x, dy = end.y - start.y;
				const vertex = region.shapes.flatMap((shape, shapeIndex) =>
					regionShapeVertices(shape).map((point, index) => ({ point, index, shapeIndex })))
					.find(({ point }) => distance(point, start) <= reach);
				if (vertex || region.shapes.some((shape) => regionContainsPoint(shape, start))) {
					const shapes = region.shapes.map((shape, shapeIndex): RegionShape => {
						if (vertex) return vertex.shapeIndex === shapeIndex ? updateVertex(shape, vertex.index, end) : shape;
						return shape.type === "polygon"
							? { ...shape, points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) }
							: { ...shape, x: shape.x + dx, y: shape.y + dy };
					});
					void store.update("regions", [{ id: region.id, shapes }]).catch(editError);
					return;
				}
			}
			const hit = [...store.getDocs("regions")].reverse().find((region) => region.shapes.some((shape) => regionContainsPoint(shape, end)));
			this.state.set({ selected: hit?.id ?? null });
		} else if (kind === "polygon") {
			if (points.length >= 3 && distance(end, points[0]!) <= 12 / engine.getView().scale) this.finish();
			else if (!points.some((point) => point.x === end.x && point.y === end.y)) this.state.set({ points: [...points, end] });
		} else {
			const shape = regionShape(kind, start, end);
			if (shape) void store.create("regions", [{ shapes: [shape] }])
				.then(([id]) => this.state.set({ selected: id })).catch(editError);
		}
		this.paint();
	}
	onPointerCancel(): void { this.press = undefined; this.rawPress = undefined; this.paint(); }
	onTap(event: MapPointerEvent): void {
		if (!this.ctx.store.permissions.isGm || event.button !== 2) return;
		const { mode, kind, points } = this.state.get();
		if (mode !== "draw" || kind !== "polygon" || points.length === 0) return;
		this.state.set({ points: points.slice(0, -1) });
	}
	onLongPress(event: MapPointerEvent): boolean {
		if (event.pointerType === "mouse") return false;
		const { mode, kind } = this.state.get();
		if (mode !== "draw" || kind !== "polygon") return false;
		this.finish();
		return true;
	}
	onKeyDown(event: KeyboardEvent): boolean {
		if (event.key === "Enter") { this.finish(); return true; }
		if (event.key === "Escape") { this.state.set({ points: [] }); return true; }
		const { mode, selected } = this.state.get();
		if ((event.key === "Delete" || event.key === "Backspace") && mode === "select" && selected) {
			void this.ctx.store.remove("regions", [selected]).then(() => this.state.set({ selected: null })).catch(editError);
			return true;
		}
		return false;
	}
}
