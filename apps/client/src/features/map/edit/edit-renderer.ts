import { distanceToPixels, type WallDoc } from "@cogm/shared";
import { Container, Graphics, Rectangle, Text } from "pixi.js";
import type { MapLayerRenderer, MapLayerRendererRegistration, MapRenderContext } from "../engine/layers";
import { distance, doorIconVisible, wallPoints } from "./edit-model";
import { mapEditing } from "./edit-state";
import { editError } from "./edit-tool";
import { paintRegionShape } from "../regions/region-paint";

class EditRenderer implements MapLayerRenderer {
	private ctx!: MapRenderContext;
	private readonly root = new Container();
	private queued = false;
	private destroyed = false;
	private inFlight = new Set<string>();

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		ctx.layer.addChild(this.root);
		const state = mapEditing(ctx.engine);
		ctx.bag.add(state.subscribe(this.schedule));
		ctx.bag.add(ctx.engine.events.on("tool", this.schedule));
		ctx.bag.add(ctx.engine.events.on("vision", this.schedule));
		ctx.bag.add(ctx.engine.events.on("layers", this.schedule));
		ctx.bag.add(ctx.engine.colors.onChange(this.schedule));
		ctx.bag.add(ctx.store.subscribe((change) => {
			if (change.type === "reset") state.set({ start: null, pointer: null, wallDragFrom: null, selected: new Set(), sourceId: null, doorMenu: null });
			if (change.type !== "docs" || ["walls", "lights", "ambientSounds", "fogReveals"].includes(change.collection)) this.schedule();
		}));
		this.schedule();
	}

	onViewChanged(): void { this.schedule(); }
	onConfigChanged(): void { this.schedule(); }

	private schedule = () => {
		if (this.queued || this.destroyed) return;
		this.queued = true;
		this.ctx.engine.nextFrame(() => {
			this.queued = false;
			if (!this.destroyed) this.draw();
		});
	};

	private async changeDoor(wall: WallDoc, action: "toggle" | "lock" | "unlock") {
		const { store } = this.ctx;
		if (this.inFlight.has(wall.id)) return;
		this.inFlight.add(wall.id);
		try {
			if (store.toggleDoor) await store.toggleDoor(wall.id, action);
			else if (store.permissions.isGm) {
				const ds = action === "lock" ? "locked" : action === "unlock" || wall.ds === "open" ? "closed" : "open";
				await store.update("walls", [{ id: wall.id, ds }]);
			}
		} catch (error) { editError(error); }
		finally { this.inFlight.delete(wall.id); }
	}

	private draw(): void {
		const { engine, store } = this.ctx;
		const gm = store.permissions.isGm;
		const mode = engine.toolMode;
		const state = mapEditing(engine);
		const { selected, start, pointer, wallDragFrom, sourceId, doorMenu } = state.get();
		const unit = 1 / engine.pixi.viewport.scaled;
		for (const child of this.root.removeChildren()) child.destroy({ children: true });
		const overlay = new Graphics();
		this.root.addChild(overlay);
		if (gm && mode === "select") {
			const scale = engine.getView().scale;
			for (const region of store.getDocs("regions")) {
				for (const shape of region.shapes) {
					paintRegionShape(overlay, shape, false, scale);
				}
			}
			if (
				engine.config.fog.enabled &&
				!engine.getHiddenLayers().includes("fog")
			) {
				for (const doc of store.getDocs("fogReveals")) {
					const color = engine.colors.get(
						doc.mode === "reveal" ? "toneSuccess" : "toneDanger",
					).color;
					overlay
						.poly([...doc.polygon], true)
						.fill({ color, alpha: 0.06 })
						.stroke({ width: 1.2 * unit, color, alpha: 0.55 });
				}
			}
		}
		for (const wall of store.getDocs("walls")) {
			const [a, b] = wallPoints(wall.c);
			if (gm && (mode === "wall" || mode === "select")) {
				const active = selected.has(wall.id);
				const color = active ? 0xffffff : wall.door !== "none" ? 0xffca73 :
					wall.move === "none" ? 0xa8aaff : wall.sight === "limited" ? 0xbbe796 : 0x93d0ff;
				overlay.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: (active ? 4 : 3) * unit, color });
				for (const point of [a, b]) overlay.circle(point.x, point.y, (active ? 6 : 3) * unit).fill(color);
			}
			if (!doorIconVisible(wall, gm, (point) => engine.canSeeWorld(point), Math.min(16 * unit, engine.config.grid.size / 3))) continue;
			const icon = new Container({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, scale: unit });
			const glyph = wall.door === "secret" ? "密" : wall.ds === "locked" ? "锁" : wall.ds === "open" ? "开" : "门";
			const border = wall.door === "secret" ? 0xc396ff : wall.ds === "locked" ? 0xff947f : 0x9fddff;
			const backdrop = new Graphics().roundRect(-16, -16, 32, 32, 8).fill(0x172332).stroke({ width: 2, color: border });
			const label = new Text({ text: glyph, anchor: 0.5, style: { fontSize: 14, fill: 0xffffff } });
			icon.addChild(backdrop, label);
			icon.eventMode = "static";
			icon.cursor = "pointer";
			icon.interactiveChildren = false;
			icon.hitArea = new Rectangle(-16, -16, 32, 32);
			icon.on("pointerdown", (event) => event.stopPropagation());
			icon.on("pointertap", (event) => {
				if (event.button !== 0) return;
				if (gm) state.set({ doorMenu: doorMenu === wall.id ? null : wall.id });
				else void this.changeDoor(wall, "toggle");
			});
			this.root.addChild(icon);
			if (gm && doorMenu === wall.id) {
				const actions = wall.ds === "locked" ? [["解锁", "unlock"]] as const
					: [[wall.ds === "open" ? "关闭" : "打开", "toggle"], ["上锁", "lock"]] as const;
				for (const [i, [name, action]] of actions.entries()) {
					const button = new Container({ x: 22 + i * 60, y: 0 });
					const box = new Graphics().roundRect(0, -16, 56, 32, 7).fill(0x172332).stroke({ width: 1, color: border });
					button.addChild(box, new Text({ text: name, x: 28, anchor: 0.5, style: { fontSize: 14, fill: 0xffffff } }));
					button.eventMode = "static";
					button.hitArea = new Rectangle(0, -16, 56, 32);
					button.cursor = "pointer";
					button.on("pointerdown", (event) => event.stopPropagation());
					button.on("pointertap", () => {
						state.set({ doorMenu: null });
						void this.changeDoor(wall, action);
					});
					const options = new Container({ x: icon.x, y: icon.y, scale: unit });
					options.addChild(button);
					this.root.addChild(options);
				}
			}
		}
		const preview = wallDragFrom ?? start;
		if (gm && mode === "wall" && preview && pointer && distance(preview, pointer) > 0) {
			overlay.moveTo(preview.x, preview.y).lineTo(pointer.x, pointer.y).stroke({ width: 2 * unit, color: 0xfbe8af });
		}
		if (!gm) return;
		const handle = (x: number, y: number, color: number) => overlay.circle(x, y, 6 * unit).fill(color)
			.stroke({ color: 0x172332, width: 2 * unit });
		if (mode === "select") {
			for (const light of store.getDocs("lights")) handle(light.x, light.y, 0xfbe8af);
			for (const sound of store.getDocs("ambientSounds")) handle(sound.x, sound.y, 0x93d0ff);
			return;
		}
		if (mode !== "light" && mode !== "sound") return;
		const { grid } = engine.config;
		const pixels = (value: number) => distanceToPixels(grid, value);
		const sources = mode === "light" ? store.getDocs("lights") : store.getDocs("ambientSounds");
		for (const source of sources) {
			const { x, y, id } = source;
			const color = mode === "light" ? 0xfbe8af : 0x93d0ff;
			handle(x, y, color);
			if (sourceId !== id) continue;
			if ("bright" in source) {
				const bright = pixels(source.bright);
				const dim = pixels(source.dim);
				overlay.circle(x, y, bright).stroke({ color, width: 1.5 * unit });
				overlay.circle(x, y, dim).stroke({ color, width: unit, alpha: 0.6 });
				if (bright > 0) handle(x + bright, y, color);
				if (dim > 0) handle(x, y + dim, color);
				const rotation = source.rotation * Math.PI / 180;
				const limit = Math.max(bright, dim) + 14 * unit;
				const end = { x: x + Math.cos(rotation) * limit, y: y + Math.sin(rotation) * limit };
				overlay.moveTo(x, y).lineTo(end.x, end.y).stroke({ color, width: unit });
				handle(end.x, end.y, 0xa8aaff);
			} else {
				const radius = pixels(source.radius);
				overlay.circle(x, y, radius).stroke({ color, width: 1.5 * unit });
				if (radius > 0) handle(x + radius, y, color);
			}
		}
	}

	destroy(): void {
		this.destroyed = true;
		this.root.destroy({ children: true });
	}
}

export const editingRenderer: MapLayerRendererRegistration = {
	id: "p4-editing", layer: "controls", create: () => new EditRenderer(),
};
