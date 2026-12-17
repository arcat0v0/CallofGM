import { expect, test } from "bun:test";
import { defaultMapConfig, TokenData, WallData, LightData, type SceneDoc } from "@cogm/shared";
import { LevelSceneDocStore } from "../src/features/map/store/level-scene-doc-store";
import type { SceneDocStore, SceneDocStoreChange } from "../src/features/map/store/scene-doc-store";

const config = defaultMapConfig({ levels: [{ id: "upper", name: "二楼", bottom: 10, top: 30 }] });
const metadata = { sort: 0, hidden: false, createdBy: null };
const own = { ...TokenData.parse({ x: 1, y: 1 }), ...metadata, id: "owned" };
const other = { ...TokenData.parse({ x: 2, y: 2, levelId: "upper" }), ...metadata, id: "other" };
const tokens = [own, other];
const walls = [{ ...WallData.parse({ c: [5, 0, 5, 20], levelId: "upper" }), ...metadata, id: "wall-up" }];
const lights = [{ ...LightData.parse({ x: 40, y: 50, bright: 10 }), ...metadata, id: "light-down" }];

test("player floor follows a moved owned token and scopes tokens, walls and lights together", () => {
	let notify: (change: SceneDocStoreChange) => void = () => {};
	const docs = { tokens, walls, lights };
	const store = new LevelSceneDocStore({
		getDocs: (collection: keyof typeof docs) => docs[collection] ?? [],
		getDoc: (collection: keyof typeof docs, id: string) => docs[collection]?.find((doc) => doc.id === id),
		getMapConfig: () => config,
		permissions: { isGm: false, ownsToken: (token: SceneDoc<"tokens">) => token.id === "owned" },
		subscribe: (listener: typeof notify) => { notify = listener; return () => {}; },
		dispose: () => {},
	} as unknown as SceneDocStore);
	const changes: SceneDocStoreChange[] = [];
	store.subscribe((change) => changes.push(change));
	expect(store.getLevelId()).toBeNull();
	expect(store.getDocs("tokens").map(({ id }) => id)).toEqual(["owned"]);
	const groundWalls = store.getDocs("walls");
	expect(groundWalls).toEqual([]);
	expect(store.getDocs("walls")).toBe(groundWalls);
	expect(store.getDocs("lights")).toHaveLength(1);
	store.followToken("other");
	expect(store.getLevelId()).toBeNull();
	const moved = { ...own, levelId: "upper" };
	tokens[0] = moved;
	notify({ type: "docs", collection: "tokens", updated: [moved], added: [], removedIds: [] });
	expect(changes).toEqual([{ type: "reset", levelChanged: true }]);
	expect(store.getLevelId()).toBe("upper");
	expect(store.getDocs("tokens").map(({ id }) => id)).toEqual(["owned", "other"]);
	const upperWalls = store.getDocs("walls");
	expect(upperWalls).toHaveLength(1);
	expect(upperWalls).not.toBe(groundWalls);
	expect(store.getDocs("walls")).toBe(upperWalls);
	expect(store.getDocs("lights")).toEqual([]);
	store.setLevelId(null);
	expect(store.getLevelId()).toBe("upper");
	store.dispose();
});

test("GM can read raw documents across levels while players cannot", () => {
	const groundToken = { ...TokenData.parse({ x: 1, y: 1 }), ...metadata, id: "ground" };
	const upperToken = { ...TokenData.parse({ x: 2, y: 2, levelId: "upper" }), ...metadata, id: "upper" };
	const upperWall = { ...WallData.parse({ c: [5, 0, 5, 20], levelId: "upper" }), ...metadata, id: "wall-up" };
	const docs = { tokens: [groundToken, upperToken], walls: [upperWall] };
	const makeSource = (isGm: boolean) =>
		new LevelSceneDocStore({
			getDocs: (collection: keyof typeof docs) => docs[collection] ?? [],
			getDoc: (collection: keyof typeof docs, id: string) =>
				docs[collection]?.find((doc) => doc.id === id),
			getMapConfig: () => config,
			permissions: { isGm, ownsToken: (token: SceneDoc<"tokens">) => token.id === "ground" },
			subscribe: () => () => {},
			dispose: () => {},
		} as unknown as SceneDocStore);
	const gm = makeSource(true);
	expect(gm.getLevelId()).toBeNull();
	expect(gm.getDocs("tokens").map(({ id }) => id)).toEqual(["ground"]);
	expect(gm.getDocsAcrossLevels("tokens").map(({ id }) => id)).toEqual(["ground", "upper"]);
	expect(gm.getDocsAcrossLevels("walls").map(({ id }) => id)).toEqual(["wall-up"]);
	gm.dispose();
	const player = makeSource(false);
	expect(player.getDocsAcrossLevels("tokens")).toEqual([]);
	expect(player.getDocsAcrossLevels("walls")).toEqual([]);
	player.dispose();
});
