import { describe, expect, test } from "bun:test";
import {
	docAudience,
	type HandoutAudiences,
	sameAudience,
	viewerCanSee,
} from "@/modules/maps/application/note-audience";
import type { StoredSceneDoc } from "@/modules/maps/application/ports";
import {
	buildCreatedEvents,
	buildNoteRevealEvents,
	buildSnapshotEvents,
	buildUpdatedEvents,
} from "@/modules/maps/application/scene-docs";

function note(
	id: string,
	data: Record<string, unknown> = {},
	hidden = false,
): StoredSceneDoc {
	return {
		id,
		sort: 0,
		hidden,
		createdBy: null,
		createdAt: 0,
		updatedAt: 0,
		data: { x: 0, y: 0, ...data },
	};
}

const AUDIENCES: HandoutAudiences = new Map([
	["h-public", { isPublic: true, characterIds: new Set<string>() }],
	["h-secret", { isPublic: false, characterIds: new Set(["pc1", "pc2"]) }],
	["h-empty", { isPublic: false, characterIds: new Set<string>() }],
]);

describe("docAudience", () => {
	test("普通笔记与未关联情报的笔记对所有人可见", () => {
		expect(docAudience("notes", note("n"), AUDIENCES)).toEqual({ kind: "public" });
		expect(
			docAudience("notes", note("n", { handoutId: null }), AUDIENCES),
		).toEqual({ kind: "public" });
		expect(docAudience("tiles", note("t"), AUDIENCES)).toEqual({ kind: "public" });
	});

	test("hidden 恒为 GM 独享", () => {
		expect(
			docAudience("notes", note("n", { handoutId: "h-public" }, true), AUDIENCES),
		).toEqual({ kind: "gm" });
	});

	test("关联情报的笔记跟随发放范围", () => {
		expect(
			docAudience("notes", note("n", { handoutId: "h-public" }), AUDIENCES),
		).toEqual({ kind: "public" });
		expect(
			docAudience("notes", note("n", { handoutId: "h-secret" }), AUDIENCES),
		).toEqual({ kind: "pcs", characterIds: ["pc1", "pc2"] });
		// 没发放过、没有接收人、情报不存在：都只有 GM 看得到
		for (const handoutId of ["h-empty", "h-unknown"]) {
			expect(
				docAudience("notes", note("n", { handoutId }), AUDIENCES),
			).toEqual({ kind: "gm" });
		}
	});

	test("只有 notes 集合受情报约束", () => {
		expect(
			docAudience("tiles", note("t", { handoutId: "h-secret" }), AUDIENCES),
		).toEqual({ kind: "public" });
	});

	test("viewerCanSee：玩家按认领人物判断，OB 只看公开，GM 恒可见", () => {
		const secret = docAudience("notes", note("n", { handoutId: "h-secret" }), AUDIENCES);
		expect(viewerCanSee(secret, { isGm: true, claimedCharacterId: null })).toBe(true);
		expect(viewerCanSee(secret, { isGm: false, claimedCharacterId: "pc1" })).toBe(true);
		expect(viewerCanSee(secret, { isGm: false, claimedCharacterId: "pc3" })).toBe(false);
		expect(viewerCanSee(secret, { isGm: false, claimedCharacterId: null })).toBe(false);
		expect(viewerCanSee({ kind: "gm" }, { isGm: false, claimedCharacterId: "pc1" })).toBe(false);
		expect(viewerCanSee({ kind: "public" }, { isGm: false, claimedCharacterId: null })).toBe(true);
	});

	test("sameAudience 比较接收人集合", () => {
		expect(sameAudience({ kind: "pcs", characterIds: ["a"] }, { kind: "pcs", characterIds: ["a"] })).toBe(true);
		expect(sameAudience({ kind: "pcs", characterIds: ["a"] }, { kind: "pcs", characterIds: ["b"] })).toBe(false);
		expect(sameAudience({ kind: "gm" }, { kind: "public" })).toBe(false);
	});
});

describe("笔记事件按受众拆分", () => {
	test("创建：公开 / 指定 PC / GM 独享各自一个事件", () => {
		const events = buildCreatedEvents(
			"scene",
			"notes",
			[
				note("a"),
				note("b", { handoutId: "h-secret" }),
				note("c", { handoutId: "h-unknown" }),
				note("d", {}, true),
			],
			AUDIENCES,
		);
		expect(events.map((e) => e.visibility)).toEqual([
			{ type: "public" },
			{ type: "selectedPcIds", pcIds: ["pc1", "pc2"] },
			{ type: "gmOnly" },
		]);
		const gmEvent = events[2]!.payload as { docs: Array<{ id: string }> };
		expect(gmEvent.docs.map((d) => d.id)).toEqual(["c", "d"]);
	});

	test("受众不变的更新沿用原范围", () => {
		const before = note("a", { handoutId: "h-secret", label: "旧" });
		const after = note("a", { handoutId: "h-secret", label: "新" });
		const events = buildUpdatedEvents("scene", "notes", [{ before, after }], AUDIENCES);
		expect(events).toHaveLength(1);
		expect(events[0]!.type).toBe("scene-doc:updated");
		expect(events[0]!.visibility).toEqual({ type: "selectedPcIds", pcIds: ["pc1", "pc2"] });
	});

	test("公开 → 指定 PC：先对玩家撤回，再补给新受众，最后由 GM 的 updated 收尾", () => {
		const before = note("a");
		const after = note("a", { handoutId: "h-secret" });
		const events = buildUpdatedEvents("scene", "notes", [{ before, after }], AUDIENCES);
		expect(events.map((e) => [e.type, e.visibility])).toEqual([
			["scene-doc:deleted", { type: "playerOnly" }],
			["scene-doc:created", { type: "selectedPcIds", pcIds: ["pc1", "pc2"] }],
			["scene-doc:updated", { type: "gmOnly" }],
		]);
	});

	test("指定 PC → 公开：旧受众不需要撤回", () => {
		const before = note("a", { handoutId: "h-secret" });
		const after = note("a");
		const events = buildUpdatedEvents("scene", "notes", [{ before, after }], AUDIENCES);
		expect(events.map((e) => [e.type, e.visibility])).toEqual([
			["scene-doc:created", { type: "playerOnly" }],
			["scene-doc:updated", { type: "gmOnly" }],
		]);
	});

	test("指定 PC → 另一批 PC：只撤回不再在内的人", () => {
		const audiences: HandoutAudiences = new Map([
			["h1", { isPublic: false, characterIds: new Set(["pc1", "pc2"]) }],
			["h2", { isPublic: false, characterIds: new Set(["pc2", "pc3"]) }],
		]);
		const events = buildUpdatedEvents(
			"scene",
			"notes",
			[{ before: note("a", { handoutId: "h1" }), after: note("a", { handoutId: "h2" }) }],
			audiences,
		);
		const deleted = events.find((e) => e.type === "scene-doc:deleted");
		expect(deleted?.visibility).toEqual({ type: "selectedPcIds", pcIds: ["pc1"] });
		const last = events[events.length - 1]!;
		expect(last.type).toBe("scene-doc:updated");
		expect(last.visibility).toEqual({ type: "gmOnly" });
	});

	test("隐藏 / 显示笔记沿用既有语义（玩家 created / deleted，GM updated）", () => {
		const shown = note("a");
		const hidden = note("a", {}, true);
		const hide = buildUpdatedEvents("scene", "notes", [{ before: shown, after: hidden }], AUDIENCES);
		expect(hide.map((e) => [e.type, e.visibility])).toEqual([
			["scene-doc:deleted", { type: "playerOnly" }],
			["scene-doc:updated", { type: "gmOnly" }],
		]);
		const show = buildUpdatedEvents("scene", "notes", [{ before: hidden, after: shown }], AUDIENCES);
		expect(show.map((e) => [e.type, e.visibility])).toEqual([
			["scene-doc:created", { type: "playerOnly" }],
			["scene-doc:updated", { type: "gmOnly" }],
		]);
	});

	test("快照：共享的玩家快照不含受限笔记，受限笔记按受众补发", () => {
		const docs = {
			tokens: [],
			tiles: [],
			drawings: [],
			templates: [],
			fogReveals: [],
			notes: [
				note("open"),
				note("secret", { handoutId: "h-secret" }),
				note("gm-only", { handoutId: "h-unknown" }),
				note("hidden", {}, true),
			],
		};
		const events = buildSnapshotEvents("scene", docs, AUDIENCES);
		const gm = events[0]!.payload as { docs: { notes: Array<{ id: string }> } };
		const player = events[1]!.payload as { docs: { notes: Array<{ id: string }> } };
		expect(gm.docs.notes.map((d) => d.id)).toEqual(["open", "secret", "gm-only", "hidden"]);
		expect(player.docs.notes.map((d) => d.id)).toEqual(["open"]);
		expect(events).toHaveLength(3);
		expect(events[2]!.visibility).toEqual({ type: "selectedPcIds", pcIds: ["pc1", "pc2"] });
	});

	test("发放情报后只补发关联且未隐藏的笔记", () => {
		const notes = [
			note("a", { handoutId: "h-secret" }),
			note("b", { handoutId: "h-secret" }, true),
			note("c", { handoutId: "h-public" }),
		];
		const events = buildNoteRevealEvents(
			"scene",
			notes,
			"h-secret",
			{ type: "selectedPcIds", pcIds: ["pc1"] },
		);
		expect(events).toHaveLength(1);
		expect((events[0]!.payload as { docs: Array<{ id: string }> }).docs.map((d) => d.id)).toEqual(["a"]);
		expect(buildNoteRevealEvents("scene", notes, "h-none", { type: "public" })).toEqual([]);
	});
});
