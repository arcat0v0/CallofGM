import { describe, expect, test } from "bun:test";
import type { SceneDoc } from "@cogm/shared";
import { DisposableBag } from "../src/features/map/engine/emitter";
import type { MapRenderContext } from "../src/features/map/engine/layers";
import { DocLayerRenderer } from "../src/features/map/engine/renderers/doc-layer-renderer";
import type {
	SceneDocStore,
	SceneDocStoreChange,
} from "../src/features/map/store/scene-doc-store";

type View = { id: string; x: number; destroyed: boolean };

class TokenViews extends DocLayerRenderer<"tokens", View> {
	protected readonly collection = "tokens" as const;
	readonly log: string[] = [];

	protected createView(doc: SceneDoc<"tokens">): View {
		this.log.push(`create:${doc.id}`);
		return { id: doc.id, x: doc.x, destroyed: false };
	}

	protected updateView(view: View, doc: SceneDoc<"tokens">): void {
		this.log.push(`update:${doc.id}`);
		view.x = doc.x;
	}

	protected destroyView(view: View): void {
		this.log.push(`destroy:${view.id}`);
		view.destroyed = true;
	}

	snapshot(): View[] {
		return [...this.views.values()];
	}
}

function token(id: string, x = 0): SceneDoc<"tokens"> {
	return { id, sort: 0, hidden: false, createdBy: null, x, y: 0 } as SceneDoc<"tokens">;
}

function fakeStore(initial: SceneDoc<"tokens">[]) {
	let docs = initial;
	const listeners = new Set<(change: SceneDocStoreChange) => void>();
	const store = {
		getDocs: (collection: string) => (collection === "tokens" ? docs : []),
		subscribe: (listener: (change: SceneDocStoreChange) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	} as unknown as SceneDocStore;
	return {
		store,
		emit: (change: SceneDocStoreChange) => {
			for (const listener of listeners) listener(change);
		},
		setDocs: (next: SceneDoc<"tokens">[]) => {
			docs = next;
		},
		listenerCount: () => listeners.size,
	};
}

function mount(renderer: TokenViews, store: SceneDocStore, bag = new DisposableBag()) {
	const ctx = { store, bag, engine: {}, layer: {} } as unknown as MapRenderContext;
	renderer.mount(ctx);
	return bag;
}

describe("DocLayerRenderer", () => {
	test("mount creates a view for every existing doc", () => {
		const { store } = fakeStore([token("a"), token("b")]);
		const renderer = new TokenViews();
		mount(renderer, store);
		expect(renderer.log).toEqual(["create:a", "create:b"]);
	});

	test("added, updated and removed docs are reconciled; other collections are ignored", () => {
		const { store, emit } = fakeStore([token("a")]);
		const renderer = new TokenViews();
		mount(renderer, store);
		emit({
			type: "docs",
			collection: "tokens",
			added: [token("b", 5)],
			updated: [token("a", 9)],
			removedIds: [],
		});
		emit({
			type: "docs",
			collection: "tiles",
			added: [token("ignored")],
			updated: [],
			removedIds: [],
		});
		emit({ type: "docs", collection: "tokens", added: [], updated: [], removedIds: ["a"] });
		expect(renderer.log).toEqual([
			"create:a",
			"create:b",
			"update:a",
			"destroy:a",
		]);
		expect(renderer.snapshot().map((view) => view.id)).toEqual(["b"]);
	});

	test("reset rebuilds everything from the store", () => {
		const { store, emit, setDocs } = fakeStore([token("a")]);
		const renderer = new TokenViews();
		mount(renderer, store);
		setDocs([token("z")]);
		emit({ type: "reset" });
		expect(renderer.log).toEqual(["create:a", "destroy:a", "create:z"]);
	});

	test("disposing the bag unsubscribes; destroy releases every view", () => {
		const { store, listenerCount } = fakeStore([token("a"), token("b")]);
		const renderer = new TokenViews();
		const bag = mount(renderer, store);
		expect(listenerCount()).toBe(1);
		const views = renderer.snapshot();
		bag.dispose();
		expect(listenerCount()).toBe(0);
		renderer.destroy();
		expect(views.every((view) => view.destroyed)).toBe(true);
		expect(renderer.snapshot()).toEqual([]);
	});
});
