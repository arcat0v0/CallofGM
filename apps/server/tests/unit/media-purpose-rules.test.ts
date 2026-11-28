import { describe, expect, test } from "bun:test";
import {
	MAX_MAP_UPLOAD_BYTES,
	MAX_MEDIA_UPLOAD_BYTES,
} from "@cogm/shared";
import {
	assertDeclaredTypeAllowedForPurpose,
	assertMimeAllowedForPurpose,
	assertWithinPurposeSize,
	resolvePurposeRule,
} from "@/modules/media";

const SITE_LIMIT = MAX_MEDIA_UPLOAD_BYTES;

describe("media purpose rules", () => {
	test("map allows 200MB and image + video; token/tile keep the site limit and images only", () => {
		const map = resolvePurposeRule("map", SITE_LIMIT);
		expect(map.maxBytes).toBe(MAX_MAP_UPLOAD_BYTES);
		expect(map.allowVideo).toBe(true);
		for (const mime of [
			"image/png",
			"image/jpeg",
			"image/webp",
			"image/gif",
			"video/webm",
			"video/mp4",
		]) {
			expect(() => assertMimeAllowedForPurpose("map", map, mime)).not.toThrow();
		}

		for (const purpose of ["token", "tile"]) {
			const rule = resolvePurposeRule(purpose, SITE_LIMIT);
			expect(rule.maxBytes).toBe(SITE_LIMIT);
			expect(rule.allowVideo).toBe(false);
			for (const mime of ["image/png", "image/jpeg", "image/webp", "image/gif"]) {
				expect(() => assertMimeAllowedForPurpose(purpose, rule, mime)).not.toThrow();
			}
			for (const mime of ["video/mp4", "video/webm", "audio/mpeg", "image/svg+xml"]) {
				expect(() => assertMimeAllowedForPurpose(purpose, rule, mime)).toThrow(
					/Unsupported mime type/,
				);
			}
		}
	});

	test("map never goes below 200MB but follows an admin who raises the site limit", () => {
		expect(resolvePurposeRule("map", 20 * 1024 * 1024).maxBytes).toBe(
			MAX_MAP_UPLOAD_BYTES,
		);
		expect(resolvePurposeRule("map", 512 * 1024 * 1024).maxBytes).toBe(
			512 * 1024 * 1024,
		);
	});

	test("legacy purposes keep the site limit and accept every sniffed type", () => {
		for (const purpose of ["general", "portrait", "scene", "audio", "handout"]) {
			const rule = resolvePurposeRule(purpose, SITE_LIMIT);
			expect(rule.maxBytes).toBe(SITE_LIMIT);
			expect(rule.allowedMimeTypes).toBeNull();
			expect(rule.strictImageProcessing).toBe(false);
			expect(() => assertMimeAllowedForPurpose(purpose, rule, "audio/mpeg")).not.toThrow();
		}
	});

	test("size check reports the purpose-specific limit", () => {
		const token = resolvePurposeRule("token", 10 * 1024 * 1024);
		expect(() => assertWithinPurposeSize(token, 10 * 1024 * 1024)).not.toThrow();
		expect(() => assertWithinPurposeSize(token, 10 * 1024 * 1024 + 1)).toThrow(
			/10MB/,
		);
		const map = resolvePurposeRule("map", 10 * 1024 * 1024);
		expect(() => assertWithinPurposeSize(map, 150 * 1024 * 1024)).not.toThrow();
		expect(() => assertWithinPurposeSize(map, MAX_MAP_UPLOAD_BYTES + 1)).toThrow(
			/200MB/,
		);
	});

	test("presign rejects an explicit declared type outside the whitelist but tolerates unknown", () => {
		const token = resolvePurposeRule("token", SITE_LIMIT);
		expect(() =>
			assertDeclaredTypeAllowedForPurpose("token", token, "audio/mpeg"),
		).toThrow(/Unsupported mime type/);
		expect(() =>
			assertDeclaredTypeAllowedForPurpose("token", token, "Image/PNG; charset=x"),
		).not.toThrow();
		expect(() =>
			assertDeclaredTypeAllowedForPurpose("token", token, "application/octet-stream"),
		).not.toThrow();
		expect(() => assertDeclaredTypeAllowedForPurpose("token", token, "")).not.toThrow();
		const general = resolvePurposeRule("general", SITE_LIMIT);
		expect(() =>
			assertDeclaredTypeAllowedForPurpose("general", general, "audio/mpeg"),
		).not.toThrow();
	});
});
