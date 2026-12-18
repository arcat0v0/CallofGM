import { distanceToPixels, type MapPoint, type WallDoc } from "@cogm/shared";
import { toast } from "sonner";
import { translateOr } from "@/i18n";
import { MapCommandError } from "@/stores/play/slices/map-slice";
import { errorText } from "@/lib/errors";
import {
	ambientAudition,
	isAmbientAuditionActive,
} from "../ambient/ambient-audition";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapPointerEvent, MapTool, MapToolContext, MapToolRegistration } from "../engine/tools";
import { distance, projectToWall, snapWallPoint, wallPoints, wallPresetKeys, wallSegment, type EditMode } from "./edit-model";
import {
	applyElementSelection,
	type SelectableElements,
} from "../selection/element-picker";
import { mapEditing } from "./edit-state";

export const EDIT_MODES = ["wall", "light", "sound"] as const;
export const EDIT_LABELS = { wall: "墙体", light: "光源", sound: "环境音" };
export const editError = (error: unknown) => toast.error(error instanceof MapCommandError && error.code
	? translateOr(`error.${error.code}`, "地图修改失败")
	: errorText(error, "map.edit.failed"));

type SourceHandle = "center" | "bright" | "dim" | "radius" | "rotation";

class EditTool implements MapTool {
	private readonly state;
	private pending = false;
	private endpoint?: { wall: WallDoc; index: number };
	private handle?: SourceHandle;

	constructor(
		private readonly ctx: MapToolContext,
		private readonly mode: EditMode,
		private readonly elements?: SelectableElements,
	) {
		this.state = mapEditing(ctx.engine);
	}

	private get reach() { return 14 / this.ctx.engine.pixi.viewport.scaled; }
	private get walls() { return this.ctx.store.getDocs("walls"); }
	private get auditioning() {
		return (
			this.mode === "sound" &&
			isAmbientAuditionActive(
				this.ctx.engine,
				this.ctx.store.permissions.isGm,
				"sound",
			)
		);
	}

	private end = () => {
		this.pending = false;
		this.endpoint = this.handle = undefined;
		this.state.set({ start: null, pointer: null, wallDragFrom: null });
	};

	deactivate(): void {
		this.end();
		this.state.set({ selected: new Set(), sourceId: null });
		if (this.mode === "sound") {
			ambientAudition(this.ctx.engine).reset();
		}
	}

	private snap(event: MapPointerEvent, ignore?: string): MapPoint {
		const grid = gridFromConfig(this.ctx.engine.config.grid);
		return snapWallPoint(event.world, this.walls.filter(({ id }) => id !== ignore),
			(point) => grid.snap(point, this.state.get().snap), this.reach, event.metaKey || event.ctrlKey);
	}

	onPointerDown(event: MapPointerEvent): boolean {
		if (!this.ctx.store.permissions.isGm) return false;
		if (event.button !== 0 || !event.isPrimary) return false;
		if (this.auditioning) {
			ambientAudition(this.ctx.engine).setUnlocked(true);
			return true;
		}
		this.pending = true;
		const { selected, wallAction, sourceId } = this.state.get();
		if (this.mode === "wall" && wallAction === "select") {
			for (const wall of this.walls.filter(({ id }) => selected.has(id))) {
				const points = wallPoints(wall.c);
				const index = points.findIndex((p) => distance(p, event.world) <= this.reach);
				if (index !== -1) {
					this.endpoint = { wall, index };
					this.state.set({ wallDragFrom: points[1 - index], pointer: points[index] });
					break;
				}
			}
		} else if (this.mode !== "wall" && sourceId) {
			const doc = this.mode === "light" ? this.ctx.store.getDoc("lights", sourceId) : this.ctx.store.getDoc("ambientSounds", sourceId);
			if (doc) {
				const points: [SourceHandle, MapPoint][] = [["center", doc]];
				const { grid } = this.ctx.engine.config;
				const pixels = (units: number) => distanceToPixels(grid, units);
				if ("bright" in doc) {
					const radians = doc.rotation * Math.PI / 180;
					const radius = pixels(Math.max(doc.bright, doc.dim)) + this.reach;
					points.push(["bright", { x: doc.x + pixels(doc.bright), y: doc.y }],
						["dim", { x: doc.x, y: doc.y + pixels(doc.dim) }],
						["rotation", { x: doc.x + Math.cos(radians) * radius, y: doc.y + Math.sin(radians) * radius }]);
				} else points.push(["radius", { x: doc.x + pixels(doc.radius), y: doc.y }]);
				this.handle = points.find(([, p]) => distance(p, event.world) <= this.reach)?.[0];
			}
		}
		return true;
	}

	onPointerMove(event: MapPointerEvent): void {
		if (!this.ctx.store.permissions.isGm) return;
		if (this.auditioning) {
			return;
		}
		if (this.mode === "wall" && (this.endpoint || (this.state.get().start && (event.buttons & 6) === 0))) {
			this.state.set({ pointer: this.snap(event, this.endpoint?.wall.id) });
		}
	}

	onPointerCancel(): void {
		this.end();
	}
	onTap(event: MapPointerEvent): void {
		if (!this.ctx.store.permissions.isGm || event.button !== 2) return;
		if (this.mode === "wall" && this.state.get().start) this.end();
	}
	onLongPress(event: MapPointerEvent): boolean {
		if (event.pointerType === "mouse") return false;
		this.end();
		return true;
	}

	onPointerUp(event: MapPointerEvent): void {
		if (this.auditioning) {
			this.pending = false;
			return;
		}
		if (!this.pending || !this.ctx.store.permissions.isGm) return;
		this.pending = false;
		const endpoint = this.endpoint;
		const handle = this.handle;
		this.endpoint = this.handle = undefined;
		if (endpoint) this.state.set({ wallDragFrom: null, pointer: null });
		void this.commit(event, endpoint, handle).catch(editError);
	}

	private async commit(event: MapPointerEvent, endpoint?: { wall: WallDoc; index: number }, handle?: SourceHandle) {
		const { store, engine } = this.ctx;
		const state = this.state.get();
		if (this.mode === "wall") {
			if (endpoint) {
				const { wall, index } = endpoint;
				const points = wallPoints(wall.c);
				points[index] = this.snap(event, wall.id);
				if (distance(...points) >= 0.01) {
					const [a, b] = points;
					await store.update("walls", [{ id: wall.id, c: [a.x, a.y, b.x, b.y] }]);
				}
				return;
			}
			if (state.wallAction === "draw") {
				const point = this.snap(event);
				const segment = state.start && wallSegment(state.start, point, state.preset);
				this.state.set({ start: point, pointer: point });
				if (segment) await store.create("walls", [segment]);
				return;
			}
			const wall = this.walls.map((wall) => ({ wall, point: projectToWall(event.world, wall) }))
				.sort((a, b) => distance(a.point, event.world) - distance(b.point, event.world))[0];
			const hit = wall && distance(wall.point, event.world) <= this.reach ? wall : undefined;
			if (state.wallAction === "split") {
				if (!hit || hit.wall.door !== "none") return;
				const [a, b] = wallPoints(hit.wall.c);
				const { x, y } = hit.point;
				if (distance(a, hit.point) < 1 || distance(b, hit.point) < 1) return;
				const ids = await store.create("walls", [{ ...hit.wall, c: [x, y, b.x, b.y] }]);
				try { await store.update("walls", [{ id: hit.wall.id, c: [a.x, a.y, x, y] }]); }
				catch (error) { await store.remove("walls", ids); throw error; }
				return;
			}
			if (!hit && this.elements) {
				const picked = this.elements.pick(event.world);
				if (picked) {
					applyElementSelection(engine, this.elements, picked);
					return;
				}
			}
			const selected = new Set(event.shiftKey || event.pointerType === "touch" ? state.selected : []);
			if (hit) {
				if (selected.has(hit.wall.id)) selected.delete(hit.wall.id);
				else selected.add(hit.wall.id);
			} else selected.clear();
			this.state.set({ selected });
			return;
		}
		const point = event.world;
		const { grid } = engine.config;
		if (this.mode === "light") {
			const doc = state.sourceId ? store.getDoc("lights", state.sourceId) : undefined;
			if (doc && handle) {
				const radius = distance(doc, point) * grid.distance / grid.size;
				const patch = handle === "center" ? point : handle === "rotation"
					? { rotation: (Math.atan2(point.y - doc.y, point.x - doc.x) * 180 / Math.PI + 360) % 360 }
					: { [handle]: radius };
				await store.update("lights", [{ id: doc.id, ...patch }]);
				return;
			}
			const hit = store.getDocs("lights").find((light) => distance(light, point) <= this.reach);
			const id = hit?.id ?? (await store.create("lights", [{ ...point, bright: grid.distance, dim: grid.distance * 2 }]))[0];
			this.state.set({ sourceId: id ?? null });
		} else {
			const doc = state.sourceId ? store.getDoc("ambientSounds", state.sourceId) : undefined;
			if (doc && handle) {
				const patch = handle === "center" ? point : { radius: distance(doc, point) * grid.distance / grid.size };
				await store.update("ambientSounds", [{ id: doc.id, ...patch }]);
				return;
			}
			const hit = store.getDocs("ambientSounds").find((sound) => distance(sound, point) <= this.reach);
			const id = hit?.id ?? (state.soundAssetId
				? (await store.create("ambientSounds", [{ ...point, radius: grid.distance * 2, assetId: state.soundAssetId }]))[0]
				: undefined);
			this.state.set({ sourceId: id ?? null });
		}
	}

	onKeyDown(event: KeyboardEvent): boolean {
		if (!this.ctx.store.permissions.isGm) return false;
		if (event.key === "Escape") { this.end(); return true; }
		if (this.mode !== "wall") {
			if (event.key === "Delete" || event.key === "Backspace") {
				const { sourceId } = this.state.get();
				if (sourceId) {
					const collection = this.mode === "light" ? "lights" : "ambientSounds";
					void this.ctx.store.remove(collection, [sourceId])
						.then(() => this.state.set({ sourceId: null }))
						.catch(editError);
					return true;
				}
			}
			return false;
		}
		const preset = wallPresetKeys[Number(event.key) - 1];
		if (preset) { this.state.set({ preset }); return true; }
		const { selected } = this.state.get();
		if ((event.key === "Delete" || event.key === "Backspace") && selected.size) {
			void this.ctx.store.remove("walls", [...selected]).then(() => this.state.set({ selected: new Set() })).catch(editError);
			return true;
		}
		return false;
	}

	getCursor(): string { return "crosshair"; }
}

export function createEditingTools(
	elements?: SelectableElements,
): MapToolRegistration[] {
	return EDIT_MODES.map((mode) => ({
		mode,
		create: (ctx) => new EditTool(ctx, mode, elements),
	}));
}

export const editingTools: MapToolRegistration[] = createEditingTools();
