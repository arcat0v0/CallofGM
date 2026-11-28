import { expect, test } from "bun:test";
import {
	ContentEntryReadQuery,
	ContentOverlayEntry,
	ContentPackManifest,
	contentOverlaySupportsVersion,
	contentOverlayTarget,
} from "../src/content-packs";

const manifest = {
	formatVersion: 1,
	id: "dnd5r-srd-zh",
	ruleId: "dnd5r",
	name: "示例覆盖包",
	version: "1.0.0",
	kind: "language-overlay",
	targetPackId: "dnd5r-srd",
	targetVersionRange: ">=1.0.0 <2.0.0",
	language: "zh-CN",
	license: { name: "CC-BY-4.0", attribution: "示例译者" },
	entryTypes: ["reference"],
};

test("overlay manifests validate the target, version range and locale", () => {
	const overlay = ContentPackManifest.parse(manifest);
	expect(contentOverlayTarget(overlay)).toBe("dnd5r-srd");
	expect(contentOverlaySupportsVersion(overlay, "1.5.0")).toBe(true);
	expect(contentOverlaySupportsVersion(overlay, "2.0.0")).toBe(false);
	for (const invalid of [
		{ kind: "content" },
		{ targetPackId: undefined },
		{ targetVersionRange: undefined },
		{ targetVersionRange: "anything" },
		{ targetPackId: manifest.id },
		{ overlayOf: "other-pack" },
		{ language: "zh CN" },
		{ priority: 1.5 },
	]) {
		expect(ContentPackManifest.safeParse({ ...manifest, ...invalid }).success).toBe(false);
	}
});

test("P1 overlay manifests resolve their existing target", () => {
	const legacy = ContentPackManifest.parse({
		...manifest,
		targetPackId: undefined,
		targetVersionRange: undefined,
		overlayOf: "dnd5r-srd",
	});
	expect(contentOverlayTarget(legacy)).toBe("dnd5r-srd");
	expect(contentOverlaySupportsVersion(legacy, "1.0.0")).toBe(true);
});

test("overlay entries can translate text without renaming the entry", () => {
	const key = { id: "sample", type: "reference" };
	expect(ContentOverlayEntry.safeParse({ ...key, data: { body: "正文" } }).success).toBe(true);
	expect(ContentOverlayEntry.safeParse(key).success).toBe(false);
	expect(ContentOverlayEntry.safeParse({ ...key, name: "译名", tags: [] }).success).toBe(false);
	expect(ContentEntryReadQuery.parse({ lang: "zh-CN", original: "true" }).original).toBe(true);
});
