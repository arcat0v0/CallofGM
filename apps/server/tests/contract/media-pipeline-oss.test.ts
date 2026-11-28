import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	MAX_MAP_UPLOAD_BYTES,
	MediaAssetDto,
	MediaAssetMetadata,
	type PresignMediaUploadResponse,
	parseMediaAssetMetadata,
} from "@cogm/shared";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { makePng, mp4Video, webmVideo } from "../helpers/media-fixtures";
import { startMockS3Server } from "../helpers/mock-s3";
import { setupTestApp, type TestContext } from "../helpers/setup";

const MB = 1024 * 1024;

describe("Media pipeline (S3-compatible OSS)", () => {
	let ctx: TestContext;
	let mockS3: ReturnType<typeof startMockS3Server>;
	let tempRoot = "";
	let localMapAssetId = "";

	const jsonHeaders = (token: string) => ({
		Authorization: `Bearer ${token}`,
		"Content-Type": "application/json",
	});

	async function putStorage(
		mode: "local" | "s3",
		accessMode: "public" | "private" = "public",
	) {
		const res = await ctx.app.handle(
			new Request("http://localhost/api/v1/admin/settings", {
				method: "PUT",
				headers: jsonHeaders(ctx.adminToken),
				body: JSON.stringify({
					storage: {
						mode,
						maxMediaUploadMb: 20,
						maxThemeUploadMb: 30,
						s3: {
							endpoint: mockS3.endpoint,
							publicUploadEndpoint: mockS3.endpoint,
							region: "us-east-1",
							bucket: "cogm-test",
							forcePathStyle: true,
							keyPrefix: "site-b",
							accessKeyId: "test-ak",
							secretAccessKey: "test-sk-1234",
							downloadBaseUrl: mockS3.downloadBaseUrl,
							accessMode,
							signedUrlTtlSeconds: 300,
						},
					},
				}),
			}),
		);
		expect(res.status).toBe(200);
	}

	/** presign → 浏览器直传（PUT 到 OSS）→ complete，返回 complete 的原始响应 */
	async function directUpload(
		token: string,
		bytes: Uint8Array,
		purpose: string,
		contentType: string,
		filename: string,
	): Promise<Response> {
		const presignRes = await ctx.app.handle(
			new Request("http://localhost/api/v1/media/presign", {
				method: "POST",
				headers: jsonHeaders(token),
				body: JSON.stringify({
					filename,
					size: bytes.byteLength,
					contentType,
					purpose,
				}),
			}),
		);
		expect(presignRes.status).toBe(200);
		const presign = (await presignRes.json()) as PresignMediaUploadResponse;
		if (presign.mode !== "direct") throw new Error("expected direct mode");
		const put = await fetch(presign.uploadUrl, {
			method: "PUT",
			headers: presign.headers,
			body: bytes,
		});
		expect(put.status).toBe(200);
		return ctx.app.handle(
			new Request("http://localhost/api/v1/media/complete", {
				method: "POST",
				headers: jsonHeaders(token),
				body: JSON.stringify({ uploadToken: presign.uploadToken }),
			}),
		);
	}

	async function directUploadOk(
		bytes: Uint8Array,
		purpose: string,
		contentType: string,
		filename: string,
	): Promise<MediaAssetDto> {
		const res = await directUpload(ctx.gmToken, bytes, purpose, contentType, filename);
		expect(res.status).toBe(200);
		return MediaAssetDto.parse(await res.json());
	}

	const get = (token: string | null, path: string) =>
		ctx.app.handle(
			new Request(`http://localhost/api/v1/media/${path}`, {
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			}),
		);

	beforeAll(async () => {
		tempRoot = await mkdtemp(join(tmpdir(), "cogm-media-pipeline-oss-"));
		mockS3 = startMockS3Server();
		ctx = await setupTestApp({
			mediaDir: join(tempRoot, "media"),
			themesDir: join(tempRoot, "themes"),
			plAccounts: ["outsider"],
		});
	});

	beforeEach(() => ctx.container.httpLimits.reset());

	afterAll(async () => {
		mockS3.server.stop(true);
		ctx.container.startupService.stop();
		ctx.container.dbContext.sqlite.close();
		await rm(tempRoot, { recursive: true, force: true });
	});

	test("seed a local map asset before OSS is enabled (migration fixture)", async () => {
		const form = new FormData();
		form.append("file", new Blob([await makePng(5000, 300)]), "legacy-map.png");
		form.append("purpose", "map");
		const res = await ctx.app.handle(
			new Request("http://localhost/api/v1/media/upload", {
				method: "POST",
				headers: { Authorization: `Bearer ${ctx.gmToken}` },
				body: form,
			}),
		);
		expect(res.status).toBe(200);
		const asset = MediaAssetDto.parse(await res.json());
		expect(asset.storageProvider).toBe("local");
		expect(parseMediaAssetMetadata(asset.metadataJson).tiles?.cols).toBe(2);
		localMapAssetId = asset.id;
	});

	test("presign: per-purpose limits and MIME whitelist apply in direct mode", async () => {
		await putStorage("s3");
		const presign = (body: Record<string, unknown>) =>
			ctx.app.handle(
				new Request("http://localhost/api/v1/media/presign", {
					method: "POST",
					headers: jsonHeaders(ctx.gmToken),
					body: JSON.stringify(body),
				}),
			);

		// 站点上限 20MB：map 仍可到 200MB，token 不行
		const map = await presign({
			filename: "big.mp4",
			size: 150 * MB,
			contentType: "video/mp4",
			purpose: "map",
		});
		expect(map.status).toBe(200);
		const mapBody = (await map.json()) as PresignMediaUploadResponse;
		expect(mapBody.mode).toBe("direct");
		expect(mapBody.maxUploadBytes).toBe(MAX_MAP_UPLOAD_BYTES);

		const token = await presign({
			filename: "big.png",
			size: 30 * MB,
			contentType: "image/png",
			purpose: "token",
		});
		expect(token.status).toBe(400);
		expect(((await token.json()) as { code: string }).code).toBe("FILE_SIZE_EXCEEDED");

		const video = await presign({
			filename: "t.mp4",
			size: MB,
			contentType: "video/mp4",
			purpose: "token",
		});
		expect(video.status).toBe(400);
		expect(((await video.json()) as { code: string }).code).toBe("UNSUPPORTED_MIME_TYPE");
	});

	test("direct upload of a map image writes thumbnail, preview and tiles to OSS and records them", async () => {
		const asset = await directUploadOk(await makePng(5000, 300), "map", "image/png", "map.png");
		expect(asset.storageProvider).toBe("s3");
		expect(asset.storageKey).toStartWith("site-b/media/");

		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		expect(metadata).toMatchObject({
			kind: "image",
			width: 5000,
			height: 300,
			tiles: { tileSize: 4096, cols: 2, rows: 1 },
		});
		for (const suffix of [".thumb.webp", ".preview.webp", ".tile-0-0.webp", ".tile-1-0.webp"]) {
			const object = mockS3.store.get(`${asset.storageKey}${suffix}`);
			expect(object?.contentType).toBe("image/webp");
			expect(object?.cacheControl).toBe("public, max-age=31536000, immutable");
		}

		// 元数据路由
		const meta = await get(ctx.gmToken, `${asset.id}/meta`);
		expect(meta.status).toBe(200);
		expect(MediaAssetMetadata.parse(await meta.json())).toEqual(metadata);

		// 原图 / 派生图 / 瓦片都沿用 302 到下载域（Cache-Control: private, no-store）
		const expectRedirect = async (path: string, key: string) => {
			const res = await get(ctx.gmToken, path);
			expect(res.status).toBe(302);
			expect(res.headers.get("cache-control")).toBe("private, no-store");
			expect(res.headers.get("location")).toBe(`${mockS3.downloadBaseUrl}/${key}`);
			return res.headers.get("location")!;
		};
		await expectRedirect(asset.id, asset.storageKey);
		await expectRedirect(`${asset.id}?variant=thumb`, `${asset.storageKey}.thumb.webp`);
		await expectRedirect(`${asset.id}?variant=preview`, `${asset.storageKey}.preview.webp`);
		const tileUrl = await expectRedirect(
			`${asset.id}/tiles/1/0`,
			`${asset.storageKey}.tile-1-0.webp`,
		);
		const tileBytes = new Uint8Array(await (await fetch(tileUrl)).arrayBuffer());
		expect((await sharp(tileBytes).metadata()).width).toBe(904);

		// 越界瓦片 404，不会去 OSS 猜键
		expect((await get(ctx.gmToken, `${asset.id}/tiles/2/0`)).status).toBe(404);
		expect((await get(ctx.gmToken, `${asset.id}/tiles/0/1`)).status).toBe(404);
	});

	test("meta, variant and tile are denied exactly like the original for non-members", async () => {
		const asset = await directUploadOk(await makePng(5000, 300), "map", "image/png", "perm.png");
		const outsider = ctx.plTokens.get("outsider")!;
		for (const path of [
			asset.id,
			`${asset.id}/meta`,
			`${asset.id}?variant=thumb`,
			`${asset.id}?variant=preview`,
			`${asset.id}/tiles/0/0`,
		]) {
			expect((await get(null, path)).status).toBe(401);
			const denied = await get(outsider, path);
			expect(denied.status).toBe(403);
			expect(denied.headers.get("location")).toBeNull();
			// 元数据直接返回 JSON，其余走 302 到下载域
			expect((await get(ctx.gmToken, path)).status).toBe(
				path.endsWith("/meta") ? 200 : 302,
			);
		}
	});

	test("private bucket mode: variants and tiles redirect to short-lived presigned URLs", async () => {
		await putStorage("s3", "private");
		const asset = await directUploadOk(await makePng(5000, 300), "map", "image/png", "priv.png");
		for (const [path, suffix] of [
			[`${asset.id}?variant=thumb`, ".thumb.webp"],
			[`${asset.id}/tiles/0/0`, ".tile-0-0.webp"],
		] as const) {
			const res = await get(ctx.gmToken, path);
			expect(res.status).toBe(302);
			const url = new URL(res.headers.get("location")!);
			expect(url.pathname).toEndWith(`${asset.storageKey}${suffix}`);
			expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
			expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
		}
		await putStorage("s3", "public");
	});

	test("direct upload of video reads dimensions with ranged requests only", async () => {
		const webm = webmVideo({ width: 4608, height: 2592 });
		mockS3.requests.length = 0;
		const asset = await directUploadOk(webm, "map", "video/webm", "loop.webm");
		expect(asset.mimeType).toBe("video/webm");
		const metadata = parseMediaAssetMetadata(asset.metadataJson);
		expect(metadata).toMatchObject({ kind: "video", width: 4608, height: 2592 });
		expect(metadata.warnings?.[0]).toContain("4608x2592");
		const videoGets = mockS3.requests.filter(
			(r) => r.method === "GET" && r.key === asset.storageKey,
		);
		expect(videoGets.length).toBeGreaterThan(0);
		expect(videoGets.every((r) => r.range !== null)).toBe(true);

		// mp4 的 moov 在文件尾部：只按范围读取，不整文件下载
		const mp4 = mp4Video({ width: 1280, height: 720, moovLast: true, mdatBytes: 300_000 });
		mockS3.requests.length = 0;
		const mp4Asset = await directUploadOk(mp4, "map", "video/mp4", "loop.mp4");
		expect(parseMediaAssetMetadata(mp4Asset.metadataJson)).toEqual({
			kind: "video",
			width: 1280,
			height: 720,
		});
		const mp4Gets = mockS3.requests.filter(
			(r) => r.method === "GET" && r.key === mp4Asset.storageKey,
		);
		expect(mp4Gets.every((r) => r.range !== null)).toBe(true);

		// 视频没有派生图：variant 请求回退到原图（302 到原对象）
		const variant = await get(ctx.gmToken, `${asset.id}?variant=thumb`);
		expect(variant.headers.get("location")).toBe(
			`${mockS3.downloadBaseUrl}/${asset.storageKey}`,
		);
	});

	test("direct upload: undecodable map images and sniffed wrong types fail and are removed from OSS", async () => {
		const corrupt = new Uint8Array(4096).fill(0x22);
		corrupt.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const before = mockS3.store.size;
		const res = await directUpload(ctx.gmToken, corrupt, "map", "image/png", "bad.png");
		expect(res.status).toBe(400);
		expect(((await res.json()) as { code: string }).code).toBe("INVALID_FILE_CONTENT");
		expect(mockS3.store.size).toBe(before);

		// 声明为 octet-stream 的 mp3 绕过 presign 的类型预检，魔数嗅探拒绝并删除对象
		const mp3 = new Uint8Array([0x49, 0x44, 0x33, 0x04, 0, 0, 0, 0, 0, 0, 0, 0]);
		const sniffed = await directUpload(
			ctx.gmToken,
			mp3,
			"token",
			"application/octet-stream",
			"x.bin",
		);
		expect(sniffed.status).toBe(400);
		expect(((await sniffed.json()) as { code: string }).code).toBe("UNSUPPORTED_MIME_TYPE");
		expect(mockS3.store.size).toBe(before);

		// 非地图用途的损坏图片保留原图、不带派生图
		const kept = await directUploadOk(corrupt, "handout", "image/png", "keep.png");
		expect(parseMediaAssetMetadata(kept.metadataJson)).toEqual({ kind: "image" });
		expect(mockS3.store.has(kept.storageKey)).toBe(true);
		expect(mockS3.store.has(`${kept.storageKey}.thumb.webp`)).toBe(false);
	});

	test("server-side upload in OSS mode (POST /media/upload) also writes derivatives", async () => {
		const form = new FormData();
		form.append("file", new Blob([await makePng(5000, 300)]), "token-big.png");
		form.append("purpose", "token");
		const res = await ctx.app.handle(
			new Request("http://localhost/api/v1/media/upload", {
				method: "POST",
				headers: { Authorization: `Bearer ${ctx.gmToken}` },
				body: form,
			}),
		);
		expect(res.status).toBe(200);
		const asset = MediaAssetDto.parse(await res.json());
		expect(asset.storageProvider).toBe("s3");
		expect(mockS3.store.has(`${asset.storageKey}.thumb.webp`)).toBe(true);
		expect(mockS3.store.has(`${asset.storageKey}.tile-1-0.webp`)).toBe(true);
	});

	test("purging an OSS asset deletes original, derivatives and tiles from the bucket", async () => {
		const asset = await directUploadOk(await makePng(9000, 300), "map", "image/png", "purge.png");
		const owned = () =>
			[...mockS3.store.keys()].filter((key) => key.startsWith(asset.storageKey));
		expect(owned().sort()).toEqual(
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
		expect(owned()).toEqual([]);
	});

	test("one-click migration copies derivatives and tiles together with the original", async () => {
		const migrate = await ctx.app.handle(
			new Request("http://localhost/api/v1/admin/settings/storage/migrate", {
				method: "POST",
				headers: jsonHeaders(ctx.adminToken),
			}),
		);
		expect(migrate.status).toBe(200);
		const status = await ctx.container.storageMigration.waitForCompletion();
		expect(status.media.failed).toBe(0);
		expect(status.media.migrated).toBeGreaterThanOrEqual(1);

		const migrated = await ctx.container.mediaRepo.findById(localMapAssetId);
		expect(migrated?.storageProvider).toBe("s3");
		const key = migrated!.storageKey;
		expect(key).toBe(`site-b/media/${localMapAssetId}.png`);
		for (const suffix of ["", ".thumb.webp", ".preview.webp", ".tile-0-0.webp", ".tile-1-0.webp"]) {
			expect(mockS3.store.has(`${key}${suffix}`)).toBe(true);
		}
		const tile = await get(ctx.gmToken, `${localMapAssetId}/tiles/1/0`);
		expect(tile.status).toBe(302);
		expect(tile.headers.get("location")).toBe(`${mockS3.downloadBaseUrl}/${key}.tile-1-0.webp`);
	});
});
