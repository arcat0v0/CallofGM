import { describe, expect, test } from "bun:test";
import type { SceneActor, SceneDoc } from "@cogm/shared";
import {
	grantedHandoutIds,
	isNoteVisible,
	type NoteDoc,
	noteAction,
	visibleNotes,
} from "../src/features/map/notes/note-visibility";
import {
	availableSceneTools,
	canToggleHidden,
	canUseSceneTool,
	deletableDrawingIds,
} from "../src/features/map/scene-tools/tool-access";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";

function note(overrides: Partial<NoteDoc> = {}): NoteDoc {
	return {
		id: "n1",
		sort: 0,
		hidden: false,
		createdBy: null,
		x: 0,
		y: 0,
		icon: "pin",
		label: "",
		text: "",
		handoutId: null,
		...overrides,
	};
}

describe("笔记在客户端的可见性", () => {
	const granted = new Set(["h1"]);
	const player = { isGm: false, grantedHandoutIds: granted };
	const gm = { isGm: true, grantedHandoutIds: new Set<string>() };

	test("GM 看到全部；玩家看不到隐藏笔记", () => {
		expect(isNoteVisible(note({ hidden: true }), gm)).toBe(true);
		expect(isNoteVisible(note({ hidden: true }), player)).toBe(false);
	});

	test("关联情报的笔记仅限已获授者", () => {
		expect(isNoteVisible(note({ handoutId: "h1" }), player)).toBe(true);
		expect(isNoteVisible(note({ handoutId: "h2" }), player)).toBe(false);
		expect(isNoteVisible(note({ handoutId: "h2" }), gm)).toBe(true);
		expect(isNoteVisible(note({ handoutId: null }), player)).toBe(true);
	});

	test("visibleNotes 按查看者过滤并保持顺序", () => {
		const notes = [
			note({ id: "a" }),
			note({ id: "b", handoutId: "h2" }),
			note({ id: "c", handoutId: "h1" }),
			note({ id: "d", hidden: true }),
		];
		expect(visibleNotes(notes, player).map((n) => n.id)).toEqual(["a", "c"]);
		expect(visibleNotes(notes, gm).map((n) => n.id)).toEqual(["a", "b", "c", "d"]);
	});

	test("grantedHandoutIds 来自已获授情报列表", () => {
		const ids = grantedHandoutIds([
			{ handout: { id: "h1", title: "", content: "", imageAssetId: null } },
			{ handout: { id: "h9", title: "", content: "", imageAssetId: null } },
		]);
		expect([...ids].sort()).toEqual(["h1", "h9"]);
	});

	test("点击行为：关联情报打开情报，普通笔记看文字，空笔记什么也不做", () => {
		expect(noteAction(note({ handoutId: "h1" }), player)).toEqual({ type: "handout", handoutId: "h1" });
		expect(noteAction(note({ handoutId: "h2" }), player)).toEqual({ type: "none" });
		// GM 可以预览任何关联情报，即使没有发放
		expect(noteAction(note({ handoutId: "h2" }), gm)).toEqual({ type: "handout", handoutId: "h2" });
		expect(noteAction(note({ label: "地窖", text: "潮湿" }), player)).toEqual({ type: "text" });
		expect(noteAction(note({ label: "只有标题" }), player)).toEqual({ type: "text" });
		expect(noteAction(note(), player)).toEqual({ type: "none" });
	});
});

describe("工具权限门控", () => {
	const GM: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
	const PLAYER: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "pc1" };
	const OBSERVER: SceneActor = { isGm: false, userId: "u2", seatRole: "ob", characterId: null };

	test("GM 拥有全部场景工具", () => {
		const permissions = createScenePermissions(GM, { allowPlayerDrawings: true });
		expect(availableSceneTools(permissions)).toEqual(["drawing", "tile", "note", "fog"]);
		expect(canToggleHidden(permissions)).toBe(true);
	});

	test("玩家只有绘图工具，且受团设置控制", () => {
		const on = createScenePermissions(PLAYER, { allowPlayerDrawings: true });
		expect(availableSceneTools(on)).toEqual(["drawing"]);
		expect(canUseSceneTool(on, "tile")).toBe(false);
		expect(canUseSceneTool(on, "note")).toBe(false);
		expect(canUseSceneTool(on, "fog")).toBe(false);
		expect(canToggleHidden(on)).toBe(false);
		const off = createScenePermissions(PLAYER, { allowPlayerDrawings: false });
		expect(availableSceneTools(off)).toEqual([]);
	});

	test("OB 没有任何场景工具", () => {
		const permissions = createScenePermissions(OBSERVER, { allowPlayerDrawings: true });
		expect(availableSceneTools(permissions)).toEqual([]);
	});

	test("玩家只能删除自己的绘图，GM 能删除全部", () => {
		const drawings = [
			{ id: "mine", createdBy: "u1", hidden: false },
			{ id: "theirs", createdBy: "u9", hidden: false },
			{ id: "hidden", createdBy: "u1", hidden: true },
		] as SceneDoc<"drawings">[];
		const player = createScenePermissions(PLAYER, { allowPlayerDrawings: true });
		expect(deletableDrawingIds(player, drawings)).toEqual(["mine"]);
		const closed = createScenePermissions(PLAYER, { allowPlayerDrawings: false });
		expect(deletableDrawingIds(closed, drawings)).toEqual([]);
		const gm = createScenePermissions(GM, { allowPlayerDrawings: false });
		expect(deletableDrawingIds(gm, drawings)).toEqual(["mine", "theirs", "hidden"]);
	});
});
