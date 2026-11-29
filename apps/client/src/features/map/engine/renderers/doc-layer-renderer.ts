import type { MapConfig, SceneDoc, SceneDocCollection } from "@cogm/shared";
import type { MapLayerRenderer, MapRenderContext } from "../layers";

/**
 * 「一份文档对应一个显示对象」的图层渲染器基类，供 token / 贴图 / 绘图 / 模板 / 笔记 /
 * 迷雾各自继承。基类负责：挂载时全量创建、订阅 `SceneDocStore` 的细粒度变化
 * （新增 / 更新 / 删除 / 场景切换）、销毁时回收全部视图。子类只写「怎么画一份文档」。
 */
export abstract class DocLayerRenderer<C extends SceneDocCollection, V>
	implements MapLayerRenderer
{
	protected ctx!: MapRenderContext;
	protected readonly views = new Map<string, V>();

	protected abstract readonly collection: C;
	protected abstract createView(doc: SceneDoc<C>): V;
	protected abstract updateView(view: V, doc: SceneDoc<C>): void;
	protected abstract destroyView(view: V): void;

	/** 配置变化（如网格尺寸变了，token 要重新排布）；默认不处理 */
	onConfigChanged?(config: MapConfig, previous: MapConfig | null): void;

	mount(ctx: MapRenderContext): void {
		this.ctx = ctx;
		this.rebuild();
		ctx.bag.add(
			ctx.store.subscribe((change) => {
				if (change.type === "reset") {
					this.rebuild();
					return;
				}
				if (change.type !== "docs" || change.collection !== this.collection) {
					return;
				}
				this.removeViews(change.removedIds);
				for (const doc of [...change.added, ...change.updated]) {
					this.upsert(doc as unknown as SceneDoc<C>);
				}
			}),
		);
	}

	private rebuild(): void {
		this.removeViews([...this.views.keys()]);
		for (const doc of this.ctx.store.getDocs(this.collection)) {
			this.upsert(doc);
		}
	}

	private upsert(doc: SceneDoc<C>): void {
		const existing = this.views.get(doc.id);
		if (existing === undefined) {
			this.views.set(doc.id, this.createView(doc));
		} else {
			this.updateView(existing, doc);
		}
	}

	private removeViews(ids: readonly string[]): void {
		for (const id of ids) {
			const view = this.views.get(id);
			if (view !== undefined) {
				this.views.delete(id);
				this.destroyView(view);
			}
		}
	}

	destroy(): void {
		this.removeViews([...this.views.keys()]);
	}
}
