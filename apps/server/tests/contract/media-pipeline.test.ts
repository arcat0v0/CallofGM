import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	MAX_MAP_UPLOAD_BYTES,
	MediaAssetDto,
	MediaAssetMetadata,
	type PresignMediaUploadResponse,
	parseMediaAssetMetadata,
} from "@cogm/shared";
import { eq } from "drizzle-orm";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { SharpImageProcessor } from "@/modules/media";
import { scenes, sessions } from "@/platform/db/schema";
import {
	makePng,
	mp4Video,
	webmVideo,
} from "../helpers/media-fixtures";
import { setupTestApp, type TestContext } from "../helpers/setup";

const MB = 1024 * 1024;

function authHeaders(token: string): Record<string, string> {
	return { Authorization: `Bearer ${token}` };
}

class Harness {
	constructor(readonly ctx: TestContext) {}

	async setStorageLimitMb(maxMediaUploadMb: number): Promise<void> {
		const res = await this.ctx.app.handle(
			new Request("http://localhost/api/v1/admin/settings", {
				method: "PUT",
				headers: {
					...authHeaders(this.ctx.adminToken),
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					storage: {
						mode: "local",
						maxMediaUploadMb,
						maxThemeUploadMb: 30,
						s3: {
							endpoint: "",
							bucket: "",
							accessKeyId: "",
							downloadBaseUrl: "",
						},
					},
				}),
			}),
		);
		expect(res.status).toBe(200);
	}

	upload(
		token: string,
		bytes: Uint8Array,
		purpose: string,
		filename = "file.bin",
	): Promise<Response> {
		const form = new FormData();
		form.append("file", new Blob([bytes]), filename);
		form.append("purpose", purpose);
		form.append("filename", filename);
		return this.ctx.app.handle(
			new Request("http://localhost/api/v1/media/upload", {
				method: "POST",
				headers: authHeaders(token),
				body: form,
			}),
		);
	}

	async uploadOk(
		token: string,
		bytes: Uint8Array,
		purpose: string,
		filename?: string,
	): Promise<MediaAssetDto> {
		const res = await this.upload(token, bytes, purpose, filename);
		expect(res.status).toBe(200);
		return MediaAssetDto.parse(await res.json());
	}

	get(token: string | null, path: string, extra: Record<string, string> = {}) {
		return this.ctx.app.handle(
			new Request(`http://localhost/api/v1/media/${path}`, {
				headers: { ...(token ? authHeaders(token) : {}), ...extra },
			}),
		);
	}

	presign(
		token: string,
		body: { filename: string; size: number; contentType: string; purpose: string },
	) {
		return this.ctx.app.handle(
			new Request("http://localhost/api/v1/media/presign", {
				method: "POST",
				headers: { ...authHeaders(token), "Content-Type": "application/json" },
				body: JSON.stringify(body),
			}),
		);
	}
}

async function bodyCode(res: Response): Promise<string> {
	return ((await res.json()) as { code: string }).code;
}

async function sizeOf(bytes: ArrayBuffer | Uint8Array) {
	const info = await sharp(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).metadata();
	return { width: info.width, height: info.height, format: info.format };
}

describe("Media pipeline (local storage)", () => {
	let ctx: TestContext;
	let h: Harness;
	let mediaDir = "";

	beforeAll(async () => {
		mediaDir = await mkdtemp(join(tmpdir(), "cogm-media-pipeline-"));
		ctx = await setupTestApp({
			mediaDir,
			players: ["member"],
			claims: [{ player: "member", role: "ob" }],
			plAccounts: ["outsider", "uploader"],
		});
		h = new Harness(ctx);
		await h.setStorageLimitMb(1);
	});

	// 上传接口按 IP 限流；每个用例前清零，避免用例间互相挤占配额
	beforeEach(() => ctx.container.httpLimits.reset());

	afterAll(async () => {
		ctx.container.startupService.stop();
		ctx.container.dbContext.sqlite.close();
		await rm(mediaDir, { recursive: true, force: true });
	});

	test("map image: metadata records size, thumbnail, preview and 4096 tiles, files land next to the original", async () => {
		const asset = await h.uploadOk(
			ctx.gmToken,
			await makePng(5000, 300),
			"map",
			"battle.png",
		);
		expect(asset.purpose).toBe("map");
		expect(asset.mimeType).toBe("image/png");

		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		expect(metadata).toEqual({
			kind: "image",
			width: 5000,
			height: 300,
			variants: {
				thumb: { width: 512, height: 31 },
				preview: { width: 2048, height: 123 },
			},
			tiles: { tileSize: 4096, cols: 2, rows: 1, width: 5000, height: 300 },
		});

		for (const suffix of [
			"",
			".thumb.webp",
			".preview.webp",
			".tile-0-0.webp",
			".tile-1-0.webp",
		]) {
			expect(existsSync(join(mediaDir, `${asset.storageKey}${suffix}`))).toBe(true);
		}

		const metaRes = await h.get(ctx.gmToken, `${asset.id}/meta`);
		expect(metaRes.status).toBe(200);
		expect(MediaAssetMetadata.parse(await metaRes.json())).toEqual(metadata);
	});

	test("variant route serves derivatives and falls back to the original when none exists", async () => {
		const big = await h.uploadOk(ctx.gmToken, await makePng(3000, 1500), "map");
		const thumb = await h.get(ctx.gmToken, `${big.id}?variant=thumb`);
		expect(thumb.status).toBe(200);
		expect(thumb.headers.get("content-type")).toBe("image/webp");
		expect(await sizeOf(await thumb.arrayBuffer())).toEqual({
			width: 512,
			height: 256,
			format: "webp",
		});
		const preview = await h.get(ctx.gmToken, `${big.id}?variant=preview`);
		expect(await sizeOf(await preview.arrayBuffer())).toEqual({
			width: 2048,
			height: 1024,
			format: "webp",
		});

		const smallBytes = await makePng(300, 200);
		const small = await h.uploadOk(ctx.gmToken, smallBytes, "token");
		const smallPreview = await h.get(ctx.gmToken, `${small.id}?variant=preview`);
		expect(smallPreview.status).toBe(200);
		expect(smallPreview.headers.get("content-type")).toBe("image/png");
		expect(new Uint8Array(await smallPreview.arrayBuffer())).toEqual(smallBytes);

		const original = await h.get(ctx.gmToken, small.id);
		expect(new Uint8Array(await original.arrayBuffer())).toEqual(smallBytes);

		const invalid = await h.get(ctx.gmToken, `${big.id}?variant=huge`);
		expect(invalid.status).toBe(400);
		expect(await bodyCode(invalid)).toBe("VALIDATION_FAILED");
	});

	test("variant of an asset without metadata (legacy upload) is the original", async () => {
		const legacyBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7, 7]);
		const legacy = await h.uploadOk(ctx.gmToken, legacyBytes, "scene");
		// 非地图用途：无法解码时保留原图，只记 kind
		expect(parseMediaAssetMetadata(legacy.metadataJson)).toEqual({ kind: "image" });
		const res = await h.get(ctx.gmToken, `${legacy.id}?variant=thumb`);
		expect(res.status).toBe(200);
		expect(new Uint8Array(await res.arrayBuffer())).toEqual(legacyBytes);
		const meta = await h.get(ctx.gmToken, `${legacy.id}/meta`);
		expect(await meta.json()).toEqual({ kind: "image" });
	});

	test("tile route serves real tiles and returns 404 for out-of-range or malformed coordinates", async () => {
		const asset = await h.uploadOk(ctx.gmToken, await makePng(5000, 300), "map");
		const tile0 = await h.get(ctx.gmToken, `${asset.id}/tiles/0/0`);
		expect(tile0.status).toBe(200);
		expect(tile0.headers.get("content-type")).toBe("image/webp");
		expect(await sizeOf(await tile0.arrayBuffer())).toEqual({
			width: 4096,
			height: 300,
			format: "webp",
		});
		const tile1 = await h.get(ctx.gmToken, `${asset.id}/tiles/1/0`);
		expect(await sizeOf(await tile1.arrayBuffer())).toEqual({
			width: 904,
			height: 300,
			format: "webp",
		});

		for (const path of ["2/0", "0/1", "-1/0", "0/-1", "abc/0", "0/1.5", "99999999/0"]) {
			const res = await h.get(ctx.gmToken, `${asset.id}/tiles/${path}`);
			expect(res.status).toBe(404);
			expect(await bodyCode(res)).toBe("MEDIA_NOT_FOUND");
		}

		const untiled = await h.uploadOk(ctx.gmToken, await makePng(300, 200), "map");
		expect((await h.get(ctx.gmToken, `${untiled.id}/tiles/0/0`)).status).toBe(404);
		expect((await h.get(ctx.gmToken, "no-such-asset/tiles/0/0")).status).toBe(404);
		expect((await h.get(ctx.gmToken, "no-such-asset/meta")).status).toBe(404);
	});

	test("tiles and variants honour Range requests like the original route", async () => {
		const asset = await h.uploadOk(ctx.gmToken, await makePng(5000, 300), "map");
		const res = await h.get(ctx.gmToken, `${asset.id}/tiles/1/0`, { Range: "bytes=0-9" });
		expect(res.status).toBe(206);
		expect(res.headers.get("accept-ranges")).toBe("bytes");
		expect((await res.arrayBuffer()).byteLength).toBe(10);
	});

	test("meta, variant and tile apply the same visibility rules as the original", async () => {
		const asset = await h.uploadOk(ctx.gmToken, await makePng(5000, 300), "map");
		const paths = [
			asset.id,
			`${asset.id}?variant=thumb`,
			`${asset.id}?variant=preview`,
			`${asset.id}/meta`,
			`${asset.id}/tiles/0/0`,
			`${asset.id}/tiles/1/0`,
		];
		const member = ctx.playerTokens.get("member")!;
		const outsider = ctx.plTokens.get("outsider")!;

		for (const path of paths) {
			expect((await h.get(null, path)).status).toBe(401);
			expect((await h.get(outsider, path)).status).toBe(403);
			expect((await h.get(member, path)).status).toBe(403);
			expect((await h.get(ctx.gmToken, path)).status).toBe(200);
		}

		// 成为团当前场景的底图后，团成员可读，局外人仍不可读
		await ctx.container.db.insert(scenes).values({
			id: "pipeline-scene",
			moduleId: ctx.moduleId,
			name: "Pipeline map",
			sortOrder: 1,
			bgAssetId: asset.id,
			createdAt: Date.now(),
			deletedAt: null,
		});
		await ctx.container.db
			.update(sessions)
			.set({ currentSceneId: "pipeline-scene" })
			.where(eq(sessions.id, ctx.sessionId));

		for (const path of paths) {
			expect((await h.get(member, path)).status).toBe(200);
			expect((await h.get(outsider, path)).status).toBe(403);
		}
	});

	test("purpose rules: map accepts video, token and tile are image-only, legacy purposes refuse video", async () => {
		const webm = webmVideo({ width: 640, height: 360 });
		const mp4 = mp4Video({ width: 640, height: 360 });
		const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0]);

		const mapWebm = await h.uploadOk(ctx.gmToken, webm, "map", "loop.webm");
		expect(mapWebm.mimeType).toBe("video/webm");
		const mapMp4 = await h.uploadOk(ctx.gmToken, mp4, "map", "loop.mp4");
		expect(mapMp4.mimeType).toBe("video/mp4");

		for (const purpose of ["token", "tile"]) {
			for (const bytes of [webm, mp4, mp3]) {
				const res = await h.upload(ctx.gmToken, bytes, purpose);
				expect(res.status).toBe(400);
				expect(await bodyCode(res)).toBe("UNSUPPORTED_MIME_TYPE");
			}
			const png = await h.uploadOk(ctx.gmToken, await makePng(64, 64), purpose);
			expect(png.mimeType).toBe("image/png");
		}

		const mapMp3 = await h.upload(ctx.gmToken, mp3, "map");
		expect(mapMp3.status).toBe(400);
		expect(await bodyCode(mapMp3)).toBe("UNSUPPORTED_MIME_TYPE");

		for (const purpose of ["general", "scene", "handout", "portrait"]) {
			const res = await h.upload(ctx.gmToken, webm, purpose);
			expect(res.status).toBe(400);
			expect(await bodyCode(res)).toBe("UNSUPPORTED_MIME_TYPE");
		}
	});

	test("purpose rules: token keeps the site limit while map is allowed up to 200MB", async () => {
		// 站点上限 1MB；不可压缩的噪声图确保 PNG 体积超过 1MB
		const noise = new Uint8Array(700 * 700 * 3);
		for (let offset = 0; offset < noise.length; offset += 65_536) {
			crypto.getRandomValues(noise.subarray(offset, offset + 65_536));
		}
		const png = new Uint8Array(
			await sharp(noise, { raw: { width: 700, height: 700, channels: 3 } })
				.png({ compressionLevel: 0 })
				.toBuffer(),
		);
		expect(png.length).toBeGreaterThan(MB);

		const token = await h.upload(ctx.gmToken, png, "token");
		expect(token.status).toBe(400);
		expect(await bodyCode(token)).toBe("FILE_SIZE_EXCEEDED");
		const scene = await h.upload(ctx.gmToken, png, "scene");
		expect(scene.status).toBe(400);

		const map = await h.uploadOk(ctx.gmToken, png, "map");
		expect(map.size).toBe(png.length);
	});

	test("presign applies per-purpose limits and MIME whitelist in local mode too", async () => {
		const base = { filename: "m.png", contentType: "image/png" };
		const map = await h.presign(ctx.gmToken, { ...base, size: 150 * MB, purpose: "map" });
		expect(map.status).toBe(200);
		expect((await map.json()) as PresignMediaUploadResponse).toEqual({
			mode: "local",
			maxUploadBytes: MAX_MAP_UPLOAD_BYTES,
		});

		const tooBig = await h.presign(ctx.gmToken, {
			...base,
			size: MAX_MAP_UPLOAD_BYTES + 1,
			purpose: "map",
		});
		expect(tooBig.status).toBe(400);
		expect(await bodyCode(tooBig)).toBe("FILE_SIZE_EXCEEDED");

		const token = await h.presign(ctx.gmToken, { ...base, size: 2 * MB, purpose: "token" });
		expect(token.status).toBe(400);
		expect(await bodyCode(token)).toBe("FILE_SIZE_EXCEEDED");

		const badType = await h.presign(ctx.gmToken, {
			filename: "t.mp3",
			size: 1000,
			contentType: "audio/mpeg",
			purpose: "token",
		});
		expect(badType.status).toBe(400);
		expect(await bodyCode(badType)).toBe("UNSUPPORTED_MIME_TYPE");

		const video = await h.presign(ctx.gmToken, {
			filename: "m.webm",
			size: 50 * MB,
			contentType: "video/webm",
			purpose: "map",
		});
		expect(video.status).toBe(200);
	});

	test("video metadata: dimensions from container headers, warning above 4096, kind-only when unreadable", async () => {
		const small = await h.uploadOk(
			ctx.gmToken,
			mp4Video({ width: 1920, height: 1080, moovLast: true }),
			"map",
		);
		expect(parseMediaAssetMetadata(small.metadataJson)).toEqual({
			kind: "video",
			width: 1920,
			height: 1080,
		});

		const huge = await h.uploadOk(
			ctx.gmToken,
			webmVideo({ width: 5120, height: 2880, unknownSizeSegment: true }),
			"map",
		);
		const hugeMeta = parseMediaAssetMetadata(huge.metadataJson);
		expect(hugeMeta).toMatchObject({ kind: "video", width: 5120, height: 2880 });
		expect(hugeMeta.warnings).toHaveLength(1);
		expect(hugeMeta.warnings?.[0]).toContain("5120x2880");
		expect(hugeMeta.variants).toBeUndefined();

		// 解析失败不阻断上传：ftyp 之后只有垃圾字节
		const ftyp = mp4Video({ width: 16, height: 16 }).subarray(0, 28);
		const broken = new Uint8Array(ftyp.length + 64).fill(0x7f);
		broken.set(ftyp);
		const unreadable = await h.uploadOk(ctx.gmToken, broken, "map");
		expect(unreadable.mimeType).toBe("video/mp4");
		expect(parseMediaAssetMetadata(unreadable.metadataJson)).toEqual({ kind: "video" });

		// 视频同样支持 Range，浏览器可拖动进度
		const ranged = await h.get(ctx.gmToken, small.id, { Range: "bytes=0-31" });
		expect(ranged.status).toBe(206);
		expect(ranged.headers.get("content-type")).toBe("video/mp4");
	});

	test("failure policy: map-family images must decode, legacy purposes keep the original", async () => {
		const corrupt = new Uint8Array(2048).fill(0x11);
		corrupt.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const before = (await readdir(mediaDir)).length;

		for (const purpose of ["map", "token", "tile"]) {
			const res = await h.upload(ctx.gmToken, corrupt, purpose);
			expect(res.status).toBe(400);
			expect(await bodyCode(res)).toBe("INVALID_FILE_CONTENT");
		}
		// 被拒绝的上传不留下任何文件
		expect((await readdir(mediaDir)).length).toBe(before);

		const kept = await h.uploadOk(ctx.gmToken, corrupt, "handout");
		expect(parseMediaAssetMetadata(kept.metadataJson)).toEqual({ kind: "image" });
		expect((await readdir(mediaDir)).length).toBe(before + 1);
	});

	test("non-map purposes also get derivatives (portrait thumbnail)", async () => {
		const portrait = await h.uploadOk(ctx.gmToken, await makePng(1200, 1600), "portrait");
		const metadata = parseMediaAssetMetadata(portrait.metadataJson);
		expect(metadata.variants?.thumb).toEqual({ width: 384, height: 512 });
		expect(metadata.variants?.preview).toBeUndefined();
		expect(metadata.tiles).toBeUndefined();
	});

	test("purging an asset deletes the original, thumbnail, preview and every tile", async () => {
		const asset = await h.uploadOk(ctx.gmToken, await makePng(9000, 300), "map");
		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		expect(metadata.tiles).toMatchObject({ cols: 3, rows: 1 });
		const related = (await readdir(mediaDir)).filter((name) =>
			name.startsWith(asset.storageKey),
		);
		expect(related.sort()).toEqual(
			[
				"",
				".thumb.webp",
				".preview.webp",
				".tile-0-0.webp",
				".tile-1-0.webp",
				".tile-2-0.webp",
			]
				.map((suffix) => `${asset.storageKey}${suffix}`)
				.sort(),
		);

		const row = await ctx.container.mediaRepo.findById(asset.id);
		await ctx.container.mediaFileCleaner.deleteAssetFiles(row!);

		const left = (await readdir(mediaDir)).filter((name) =>
			name.startsWith(asset.storageKey),
		);
		expect(left).toEqual([]);
		// 清理幂等：文件已不存在时再次调用不报错
		await ctx.container.mediaFileCleaner.deleteAssetFiles(row!);
	});
});

describe("Media pipeline decompression-bomb guard", () => {
	let ctx: TestContext;
	let h: Harness;
	let mediaDir = "";

	beforeAll(async () => {
		mediaDir = await mkdtemp(join(tmpdir(), "cogm-media-bomb-"));
		ctx = await setupTestApp({
			mediaDir,
			mediaImageProcessor: new SharpImageProcessor({ maxInputPixels: 10_000 }),
		});
		h = new Harness(ctx);
	});

	// 上传接口按 IP 限流；每个用例前清零，避免用例间互相挤占配额
	beforeEach(() => ctx.container.httpLimits.reset());

	afterAll(async () => {
		ctx.container.startupService.stop();
		ctx.container.dbContext.sqlite.close();
		await rm(mediaDir, { recursive: true, force: true });
	});

	test("images above the pixel cap are rejected for every purpose and leave no files", async () => {
		const png = await makePng(200, 200);
		for (const purpose of ["map", "token", "scene", "general", "portrait"]) {
			const res = await h.upload(ctx.gmToken, png, purpose);
			expect(res.status).toBe(400);
			expect(await bodyCode(res)).toBe("IMAGE_DIMENSIONS_EXCEEDED");
		}
		expect(await readdir(mediaDir)).toEqual([]);

		const ok = await h.uploadOk(ctx.gmToken, await makePng(100, 100), "map");
		expect(parseMediaAssetMetadata(ok.metadataJson)).toMatchObject({
			width: 100,
			height: 100,
		});
	});
});
