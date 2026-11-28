import { describe, expect, test } from "bun:test";
import {
	canCreateSceneDoc,
	canDeleteSceneDoc,
	canUpdateSceneDoc,
	type SceneActor,
	type SceneDocCollection,
} from "../src";

const gm: SceneActor = { isGm: true, userId: "gm", seatRole: null, characterId: null };
const pc: SceneActor = { isGm: false, userId: "u1", seatRole: "pc", characterId: "c1" };
const other: SceneActor = { isGm: false, userId: "u2", seatRole: "pc", characterId: "c2" };
const ob: SceneActor = { isGm: false, userId: null, seatRole: "ob", characterId: null };
const open = { allowPlayerDrawings: true };
const closed = { allowPlayerDrawings: false };
const collections: SceneDocCollection[] = ["tokens", "tiles", "drawings", "templates", "notes", "fogReveals"];

describe("scene doc permissions", () => {
	test("GM may do anything", () => {
		for (const collection of collections) {
			expect(canCreateSceneDoc(gm, collection, open)).toBe(true);
			expect(canDeleteSceneDoc(gm, collection, { createdBy: "x" }, open)).toBe(true);
		}
	});

	test("players create only templates and (when allowed) drawings", () => {
		for (const collection of collections) {
			const expected = collection === "templates" || collection === "drawings";
			expect(canCreateSceneDoc(pc, collection, open)).toBe(expected);
			expect(canCreateSceneDoc(ob, collection, open)).toBe(false);
		}
		expect(canCreateSceneDoc(pc, "drawings", closed)).toBe(false);
		expect(canCreateSceneDoc(pc, "templates", closed)).toBe(true);
	});

	test("players move and rotate only tokens they own", () => {
		const own = { createdBy: null, data: { characterId: "c1", ownerUserIds: [] } };
		const viaOwner = { createdBy: null, data: { characterId: null, ownerUserIds: ["u1"] } };
		const foreign = { createdBy: null, data: { characterId: "c2", ownerUserIds: [] } };
		expect(canUpdateSceneDoc(pc, "tokens", own, ["x", "y", "rotation"], open)).toBe(true);
		expect(canUpdateSceneDoc(pc, "tokens", viaOwner, ["x"], open)).toBe(true);
		expect(canUpdateSceneDoc(pc, "tokens", foreign, ["x"], open)).toBe(false);
		expect(canUpdateSceneDoc(pc, "tokens", own, ["name"], open)).toBe(false);
		expect(canUpdateSceneDoc(pc, "tokens", own, ["hidden"], open)).toBe(false);
		expect(canUpdateSceneDoc(pc, "tokens", { ...own, hidden: true }, ["x"], open)).toBe(false);
		expect(
			canUpdateSceneDoc(pc, "tokens", { ...own, data: { ...own.data, locked: true } }, ["x"], open),
		).toBe(false);
		expect(canUpdateSceneDoc(ob, "tokens", own, ["x"], open)).toBe(false);
		expect(canUpdateSceneDoc(other, "tokens", own, ["x"], open)).toBe(false);
	});

	test("players only touch their own templates and drawings", () => {
		const mine = { createdBy: "u1", data: {} };
		const theirs = { createdBy: "u2", data: {} };
		expect(canUpdateSceneDoc(pc, "templates", mine, ["x"], open)).toBe(true);
		expect(canUpdateSceneDoc(pc, "templates", theirs, ["x"], open)).toBe(false);
		expect(canDeleteSceneDoc(pc, "templates", mine, open)).toBe(true);
		expect(canDeleteSceneDoc(pc, "templates", theirs, open)).toBe(false);
		expect(canDeleteSceneDoc(pc, "drawings", mine, open)).toBe(true);
		expect(canDeleteSceneDoc(pc, "drawings", mine, closed)).toBe(false);
		for (const collection of ["tiles", "notes", "fogReveals"] as const) {
			expect(canUpdateSceneDoc(pc, collection, mine, ["x"], open)).toBe(false);
			expect(canDeleteSceneDoc(pc, collection, mine, open)).toBe(false);
		}
	});
});
