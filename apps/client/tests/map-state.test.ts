import { describe, expect, test } from "bun:test";
import { defaultMapConfig, type SceneDoc } from "@cogm/shared";
import {
	applyMapConfigUpdated,
	applyMapTempMessage,
	applySceneChanged,
	applySceneDocSnapshot,
	applySceneDocsDeleted,
	applySceneDocsUpserted,
	emptyMapSceneState,
	emptyTempState,
	isTempEmpty,
	MAP_TEMP_TTL_MS,
	type MapSceneState,
	MAX_TEMP_PINGS,
	pruneTempState,
	removeDocs,
	stateFromSnapshot,
	upsertDocs,
} from "../src/features/map/store/map-state";

const SCENE = "scene-1";

function token(id: string, sort: number, x = 0): SceneDoc<"tokens"> {
	return {
		id,
		sort,
		hidden: false,
		createdBy: null,
		x,
		y: 0,
		width: 1,
		height: 1,
		rotation: 0,
		elevation: 0,
		img: null,
		name: id,
		displayName: "owner-hover",
		displayBars: "owner-hover",
		disposition: "neutral",
		characterId: null,
		linked: false,
		ownerUserIds: [],
		bars: [],
		statusIds: [],
		locked: false,
	};
}

function inScene(overrides: Partial<MapSceneState> = {}): MapSceneState {
	return {
		...emptyMapSceneState(),
		mapScene: { id: SCENE, name: "Cave", config: defaultMapConfig() },
		...overrides,
	};
}

function tempPayload(
	message: Record<string, unknown>,
	from: Partial<{ holderKey: string; name: string; isGm: boolean }> = {},
) {
	return {
		from: {
			holderKey: "user:1",
			name: "Ann",
			isGm: false,
			color: "hsl(10 75% 62%)",
			...from,
		},
		message: { sceneId: SCENE, ...message },
	};
}

describe("doc collection reducers", () => {
	test("upsertDocs replaces by id and keeps sort order", () => {
		const a = token("a", 2);
		const b = token("b", 1);
		const merged = upsertDocs([a], [b, { ...a, x: 50 }]);
		expect(merged.map((doc) => doc.id)).toEqual(["b", "a"]);
		expect(merged[1]?.x).toBe(50);
	});

	test("upsertDocs and removeDocs return the same array when nothing changes", () => {
		const current = [token("a", 1)];
		expect(upsertDocs(current, [])).toBe(current);
		expect(removeDocs(current, [])).toBe(current);
		expect(removeDocs(current, ["missing"])).toBe(current);
		expect(removeDocs(current, ["a"])).toEqual([]);
	});
});

describe("scene lifecycle reducers", () => {
	test("snapshot with a map scene hydrates config and docs", () => {
		const config = defaultMapConfig({ padding: 0.1 });
		const state = stateFromSnapshot(
			emptyMapSceneState(),
			{ kind: "map", sessionSceneId: SCENE, name: "Cave", map: config },
			{
				sceneId: SCENE,
				docs: {
					tokens: [token("b", 2), token("a", 1)],
					tiles: [],
					drawings: [],
					templates: [],
					notes: [],
					fogReveals: [],
				},
			},
		);
		expect(state.mapScene).toEqual({ id: SCENE, name: "Cave", config });
		expect(state.mapDocs.tokens.map((doc) => doc.id)).toEqual(["a", "b"]);
	});

	test("snapshot of a stage scene (or no scene) is the empty state", () => {
		const stage = stateFromSnapshot(
			inScene(),
			{ kind: "stage", sessionSceneId: null, name: "Hall", map: null },
			null,
		);
		expect(stage.mapScene).toBeNull();
		expect(stage.mapDocs.tokens).toEqual([]);
		expect(
			stateFromSnapshot(inScene(), null, undefined).mapScene,
		).toBeNull();
	});

	test("snapshot docs for another scene are ignored", () => {
		const state = stateFromSnapshot(
			emptyMapSceneState(),
			{
				kind: "map",
				sessionSceneId: SCENE,
				name: "Cave",
				map: defaultMapConfig(),
			},
			{
				sceneId: "other",
				docs: {
					tokens: [token("x", 1)],
					tiles: [],
					drawings: [],
					templates: [],
					notes: [],
					fogReveals: [],
				},
			},
		);
		expect(state.mapDocs.tokens).toEqual([]);
	});

	test("a reconnect snapshot of the same scene keeps temp state, a new scene clears it", () => {
		const withCursor = inScene({
			mapTemp: {
				...emptyTempState(),
				cursors: {
					"user:1": {
						holderKey: "user:1",
						name: "Ann",
						color: "c",
						isGm: false,
						position: { x: 1, y: 2 },
						updatedAt: 1,
					},
				},
			},
		});
		const current = {
			kind: "map" as const,
			sessionSceneId: SCENE,
			name: "Cave",
			map: defaultMapConfig(),
		};
		expect(stateFromSnapshot(withCursor, current, null).mapTemp).toBe(
			withCursor.mapTemp,
		);
		expect(
			isTempEmpty(
				stateFromSnapshot(
					withCursor,
					{ ...current, sessionSceneId: "scene-2" },
					null,
				).mapTemp,
			),
		).toBe(true);
	});

	test("scene:changed to a map clears docs; to a stage scene clears everything", () => {
		const loaded = inScene({
			mapDocs: { ...emptyMapSceneState().mapDocs, tokens: [token("a", 1)] },
		});
		const toMap = applySceneChanged(loaded, {
			sceneId: "module-scene",
			name: "Crypt",
			bgAssetId: null,
			kind: "map",
			sessionSceneId: "scene-2",
			map: defaultMapConfig(),
		});
		expect(toMap.mapScene?.id).toBe("scene-2");
		expect(toMap.mapDocs.tokens).toEqual([]);

		const toStage = applySceneChanged(loaded, {
			sceneId: "hall",
			name: "Hall",
			bgAssetId: null,
			kind: "stage",
			sessionSceneId: null,
			map: null,
		});
		expect(toStage.mapScene).toBeNull();
		expect(toStage.mapDocs.tokens).toEqual([]);
	});

	test("scene:changed between stage scenes is a no-op", () => {
		const stage = emptyMapSceneState();
		expect(
			applySceneChanged(stage, {
				sceneId: "hall",
				name: "Hall",
				bgAssetId: null,
			}),
		).toBe(stage);
		expect(applySceneChanged(stage, { nonsense: true })).toBe(stage);
	});

	test("scene:map-updated replaces config and name of the matching scene only", () => {
		const state = inScene();
		const config = defaultMapConfig({ padding: 0.4 });
		const next = applyMapConfigUpdated(state, {
			sceneId: SCENE,
			name: "Cave II",
			map: config,
		});
		expect(next.mapScene).toEqual({ id: SCENE, name: "Cave II", config });
		expect(
			applyMapConfigUpdated(state, { sceneId: "other", name: "x", map: config }),
		).toBe(state);
	});
});

describe("scene-doc event reducers", () => {
	test("scene-doc:snapshot replaces all collections for the active scene", () => {
		const state = inScene({
			mapDocs: { ...emptyMapSceneState().mapDocs, tokens: [token("old", 1)] },
		});
		const next = applySceneDocSnapshot(state, {
			sceneId: SCENE,
			docs: { tokens: [token("n1", 1), token("n2", 2)] },
		});
		expect(next.mapDocs.tokens.map((doc) => doc.id)).toEqual(["n1", "n2"]);
		expect(next.mapDocs.tiles).toEqual([]);
		expect(
			applySceneDocSnapshot(state, { sceneId: "other", docs: {} }),
		).toBe(state);
	});

	test("created and updated upsert; deleted removes; other scenes are ignored", () => {
		let state = inScene();
		state = applySceneDocsUpserted(state, {
			sceneId: SCENE,
			collection: "tokens",
			docs: [token("a", 1), token("b", 2)],
		});
		expect(state.mapDocs.tokens).toHaveLength(2);
		state = applySceneDocsUpserted(state, {
			sceneId: SCENE,
			collection: "tokens",
			docs: [token("a", 1, 99)],
		});
		expect(state.mapDocs.tokens[0]?.x).toBe(99);
		state = applySceneDocsDeleted(state, {
			sceneId: SCENE,
			collection: "tokens",
			ids: ["a"],
		});
		expect(state.mapDocs.tokens.map((doc) => doc.id)).toEqual(["b"]);

		const ignored = applySceneDocsUpserted(state, {
			sceneId: "other",
			collection: "tokens",
			docs: [token("z", 1)],
		});
		expect(ignored).toBe(state);
		expect(
			applySceneDocsDeleted(state, {
				sceneId: "other",
				collection: "tokens",
				ids: ["b"],
			}),
		).toBe(state);
	});

	test("unchanged collections keep their array identity (cheap diffing)", () => {
		const base = applySceneDocsUpserted(inScene(), {
			sceneId: SCENE,
			collection: "tokens",
			docs: [token("a", 1)],
		});
		const next = applySceneDocsUpserted(base, {
			sceneId: SCENE,
			collection: "tiles",
			docs: [],
		});
		expect(next.mapDocs.tokens).toBe(base.mapDocs.tokens);
	});

	test("malformed payloads are ignored", () => {
		const state = inScene();
		expect(applySceneDocsUpserted(state, { sceneId: SCENE })).toBe(state);
		expect(
			applySceneDocsUpserted(state, {
				sceneId: SCENE,
				collection: "nope",
				docs: [],
			}),
		).toBe(state);
		expect(applySceneDocSnapshot(state, null)).toBe(state);
	});
});

describe("temp channel reducers", () => {
	const now = 10_000;

	test("cursor set, update and clear (null position)", () => {
		let state = applyMapTempMessage(
			inScene(),
			tempPayload({ type: "map:cursor", position: { x: 5, y: 6 } }),
			now,
		);
		expect(state.mapTemp.cursors["user:1"]).toMatchObject({
			name: "Ann",
			position: { x: 5, y: 6 },
			updatedAt: now,
		});
		state = applyMapTempMessage(
			state,
			tempPayload({ type: "map:cursor", position: null }),
			now + 1,
		);
		expect(state.mapTemp.cursors).toEqual({});
	});

	test("clearing a cursor that does not exist returns the same state", () => {
		const state = inScene();
		expect(
			applyMapTempMessage(
				state,
				tempPayload({ type: "map:cursor", position: null }),
				now,
			),
		).toBe(state);
	});

	test("pings accumulate with the default style and are capped", () => {
		let state = inScene();
		for (let index = 0; index < MAX_TEMP_PINGS + 5; index += 1) {
			state = applyMapTempMessage(
				state,
				tempPayload({ type: "map:ping", position: { x: index, y: 0 } }),
				now + index,
			);
		}
		expect(state.mapTemp.pings).toHaveLength(MAX_TEMP_PINGS);
		expect(state.mapTemp.pings.at(-1)?.style).toBe("ping");
		expect(state.mapTemp.pings.at(-1)?.position.x).toBe(MAX_TEMP_PINGS + 4);
	});

	test("rulers keep waypoints per sender and clear on empty", () => {
		let state = applyMapTempMessage(
			inScene(),
			tempPayload({
				type: "map:ruler",
				waypoints: [
					{ x: 0, y: 0 },
					{ x: 100, y: 0 },
				],
				gmOnly: true,
			}),
			now,
		);
		expect(state.mapTemp.rulers["user:1"]?.waypoints).toHaveLength(2);
		expect(state.mapTemp.rulers["user:1"]?.gmOnly).toBe(true);
		state = applyMapTempMessage(
			state,
			tempPayload({ type: "map:ruler", waypoints: [] }),
			now,
		);
		expect(state.mapTemp.rulers).toEqual({});
	});

	test("drag previews are keyed by token and cleared by a null position", () => {
		let state = applyMapTempMessage(
			inScene(),
			tempPayload({
				type: "map:drag-preview",
				tokenId: "t1",
				position: { x: 10, y: 20 },
			}),
			now,
		);
		expect(state.mapTemp.dragPreviews.t1?.position).toEqual({ x: 10, y: 20 });
		state = applyMapTempMessage(
			state,
			tempPayload({ type: "map:drag-preview", tokenId: "t1", position: null }),
			now,
		);
		expect(state.mapTemp.dragPreviews).toEqual({});
	});

	test("messages for another scene, outside a map, or malformed are dropped", () => {
		const state = inScene();
		expect(
			applyMapTempMessage(
				state,
				{
					...tempPayload({ type: "map:cursor", position: { x: 1, y: 1 } }),
					message: {
						type: "map:cursor",
						sceneId: "other",
						position: { x: 1, y: 1 },
					},
				},
				now,
			),
		).toBe(state);
		const none = emptyMapSceneState();
		expect(
			applyMapTempMessage(
				none,
				tempPayload({ type: "map:cursor", position: { x: 1, y: 1 } }),
				now,
			),
		).toBe(none);
		expect(applyMapTempMessage(state, { garbage: 1 }, now)).toBe(state);
	});

	test("pruneTempState expires entries by their own TTL and keeps identity when nothing expires", () => {
		const peer = { holderKey: "k", name: "n", color: "c", isGm: false };
		const temp = {
			cursors: {
				fresh: { ...peer, position: { x: 0, y: 0 }, updatedAt: 9_000 },
				stale: {
					...peer,
					position: { x: 0, y: 0 },
					updatedAt: 9_000 - MAP_TEMP_TTL_MS.cursor - 1,
				},
			},
			pings: [
				{
					...peer,
					id: "p1",
					position: { x: 0, y: 0 },
					style: "ping" as const,
					createdAt: 9_000 - MAP_TEMP_TTL_MS.ping - 1,
				},
				{
					...peer,
					id: "p2",
					position: { x: 0, y: 0 },
					style: "alert" as const,
					createdAt: 9_500,
				},
			],
			rulers: {},
			dragPreviews: {
				old: {
					...peer,
					tokenId: "old",
					position: { x: 0, y: 0 },
					updatedAt: 9_000 - MAP_TEMP_TTL_MS.dragPreview - 1,
				},
			},
		};
		const pruned = pruneTempState(temp, 9_000);
		expect(Object.keys(pruned.cursors)).toEqual(["fresh"]);
		expect(pruned.pings.map((ping) => ping.id)).toEqual(["p2"]);
		expect(pruned.dragPreviews).toEqual({});
		expect(pruneTempState(pruned, 9_000)).toBe(pruned);
		expect(isTempEmpty(pruneTempState(pruned, 9_000 + 60_000))).toBe(true);
	});
});
