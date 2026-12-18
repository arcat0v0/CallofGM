import { Graphics } from "pixi.js";
import type { MapEngine } from "../engine/map-engine";
import type { FogSettings } from "../scene-tools/settings";
import type { SceneDocStore } from "../store/scene-doc-store";
import type { FogOverlay } from "./fog-tool";

const VERTEX_RADIUS_PX = 5;

/**
 * 迷雾草稿预览：画在 `controls` 图层。揭开用成功色、遮蔽用危险色（均为主题 token），
 * 半透明填充 + 描边；多边形显示顶点与橡皮筋，画笔显示光标圈。
 */
export class PixiFogOverlay implements FogOverlay {
	private readonly graphics = new Graphics({ label: "fog-draft" });
	private draft: Parameters<FogOverlay["show"]>[0] = null;
	private readonly unsubscribe: Array<() => void>;

	constructor(
		private readonly engine: MapEngine,
		private readonly store: SceneDocStore,
		private readonly settings: FogSettings,
	) {
		this.graphics.eventMode = "none";
		this.graphics.visible = false;
		engine.layer("controls").addChild(this.graphics);
		this.unsubscribe = [
			engine.colors.onChange(() => this.draw()),
			engine.events.on("viewport", () => this.draw()),
			engine.events.on("layers", () => this.draw()),
			store.subscribe((change) => {
				if (
					change.type === "reset" ||
					change.type === "config" ||
					(change.type === "docs" && change.collection === "fogReveals")
				) {
					this.draw();
				}
			}),
			settings.subscribe(() => this.draw()),
		];
		this.draw();
	}

	show(draft: Parameters<FogOverlay["show"]>[0]): void {
		this.draft = draft;
		this.draw();
	}

	private draw(): void {
		this.engine.invalidate();
		const g = this.graphics;
		g.clear();
		const draft = this.draft;
		let operations = false;
		if (
			this.engine.config.fog.enabled &&
			!this.engine.getHiddenLayers().includes("fog") &&
			this.store.permissions.isGm
		) {
			const docs = this.store.getDocs("fogReveals");
			const unit = 1 / Math.max(0.0001, this.engine.getView().scale);
			for (const doc of docs) {
				operations = true;
				const active = doc.id === this.settings.selectedId;
				const { color } = this.engine.colors.get(
					doc.mode === "reveal" ? "toneSuccess" : "toneDanger",
				);
				g.poly([...doc.polygon], true).fill({
					color,
					alpha: active ? 0.2 : 0.06,
				});
				g.poly([...doc.polygon], true).stroke({
					width: (active ? 2.2 : 1.1) * unit,
					color,
					alpha: active ? 1 : 0.55,
				});
			}
		}
		g.visible = draft !== null || operations;
		if (!draft) {
			return;
		}
		const { color } = this.engine.colors.get(
			draft.mode === "reveal" ? "toneSuccess" : "toneDanger",
		);
		const unit = 1 / Math.max(0.0001, this.engine.getView().scale);
		for (const polygon of draft.polygons) {
			g.poly([...polygon], true).fill({ color, alpha: 0.28 });
		}
		for (const polygon of draft.polygons) {
			g.poly([...polygon], true).stroke({
				width: 1.5 * unit,
				color,
				alpha: 0.9,
			});
		}
		const vertices = draft.vertices;
		if (vertices && vertices.length > 0) {
			if (vertices.length >= 6) {
				g.poly([...vertices], true).fill({ color, alpha: 0.2 });
			}
			g.poly([...vertices], false).stroke({
				width: 2 * unit,
				color,
				alpha: 0.95,
			});
			if (draft.cursor) {
				g.moveTo(
					vertices[vertices.length - 2] as number,
					vertices[vertices.length - 1] as number,
				)
					.lineTo(draft.cursor.x, draft.cursor.y)
					.stroke({ width: 1.5 * unit, color, alpha: 0.7 });
			}
			for (let index = 0; index + 1 < vertices.length; index += 2) {
				const first = index === 0;
				g.circle(
					vertices[index] as number,
					vertices[index + 1] as number,
					VERTEX_RADIUS_PX * unit * (first ? 1.5 : 1),
				)
					.fill({ color, alpha: first ? 0.45 : 0.95 })
					.stroke({ width: 1.5 * unit, color, alpha: 1 });
			}
		}
		if (draft.ring) {
			g.circle(
				draft.ring.center.x,
				draft.ring.center.y,
				draft.ring.radius,
			).stroke({
				width: 1.5 * unit,
				color,
				alpha: 0.85,
			});
		}
	}

	destroy(): void {
		for (const off of this.unsubscribe) {
			off();
		}
		this.graphics.destroy();
	}
}
