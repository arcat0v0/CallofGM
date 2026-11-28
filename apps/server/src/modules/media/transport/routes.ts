import {
	CompleteMediaUploadRequest,
	MediaAssetDto,
	MediaAssetMetadata,
	MediaPurpose,
	MediaVariant,
	PresignMediaUploadRequest,
	PresignMediaUploadResponse,
} from "@cogm/shared";
import { Elysia, t } from "elysia";
import type { Container } from "@/bootstrap/container";
import { validationFailed } from "@/platform/errors/validation";
import { assertTrustedOrigin } from "@/platform/security/origin";
import { clientIp } from "@/platform/security/request-ip";
import { MediaAssetNotFoundError } from "../domain/media-errors";
import {
	type MediaReadTarget,
	ReadMediaUseCase,
	type ReadMediaResult,
} from "../application/read-media";
import {
	CompleteMediaUploadUseCase,
	PresignMediaUploadUseCase,
	requireMediaUploader,
	UploadMediaUseCase,
} from "../application/upload-media";

export function createMediaRoutes(container: Container) {
	const uploadUseCase = new UploadMediaUseCase(
		container.mediaRepo,
		container.mediaStorage,
		container.idGenerator,
		container.clock,
		container.siteSettings,
		container.mediaImageProcessor,
	);

	const presignUseCase = new PresignMediaUploadUseCase(
		container.mediaRepo,
		container.siteSettings,
		container.idGenerator,
		container.clock,
	);

	const completeUseCase = new CompleteMediaUploadUseCase(
		container.mediaRepo,
		container.siteSettings,
		container.idGenerator,
		container.clock,
		container.mediaImageProcessor,
	);

	const readUseCase = new ReadMediaUseCase(
		container.mediaRepo,
		container.mediaStorage,
		container.siteSettings,
	);

	return new Elysia()
		.use(container.authPlugin)
		.post(
			"/api/v1/media/presign",
			async ({ body, actor, request, server }) => {
				const ownerId = requireMediaUploader(actor);
				const security = container.siteSettings.getSecurityConfig();
				assertTrustedOrigin(request, security.corsOrigins, security.trustProxy);
				container.httpLimits.uploadRateLimiter.assert(
					clientIp(request, server, security.trustProxy),
				);
				const parsed = PresignMediaUploadRequest.safeParse(body);
				if (!parsed.success) {
					throw validationFailed(parsed.error);
				}
				const result = await presignUseCase.execute({
					ownerId,
					...parsed.data,
				});
				return PresignMediaUploadResponse.parse(result);
			},
		)
		.post("/api/v1/media/complete", async ({ body, actor, request }) => {
			const ownerId = requireMediaUploader(actor);
			const security = container.siteSettings.getSecurityConfig();
			assertTrustedOrigin(request, security.corsOrigins, security.trustProxy);
			const parsed = CompleteMediaUploadRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}
			const asset = await completeUseCase.execute({
				ownerId,
				uploadToken: parsed.data.uploadToken,
				sha256: parsed.data.sha256,
			});
			return MediaAssetDto.parse(asset);
		})
		.post(
			"/api/v1/media/upload",
			async ({ body, actor, request, server }) => {
				const ownerId = requireMediaUploader(actor);
				const security = container.siteSettings.getSecurityConfig();
				assertTrustedOrigin(request, security.corsOrigins, security.trustProxy);
				container.httpLimits.uploadRateLimiter.assert(
					clientIp(request, server, security.trustProxy),
				);
				const file = body.file as Blob;
				const parsedPurpose = MediaPurpose.safeParse(body.purpose ?? "general");
				if (!parsedPurpose.success) {
					throw validationFailed(parsedPurpose.error);
				}
				const purpose = parsedPurpose.data;
				const filename = body.filename || "file";

				const asset = await uploadUseCase.execute({
					ownerId,
					blob: file,
					filename,
					purpose,
				});

				return MediaAssetDto.parse(asset);
			},
			{
				body: t.Object({
					file: t.File(),
					purpose: t.Optional(t.String()),
					filename: t.Optional(t.String()),
				}),
			},
		)
		.get("/api/v1/media/:id/meta", async ({ params, actor }) => {
			const metadata = await readUseCase.metadata(actor, params.id);
			return MediaAssetMetadata.parse(metadata);
		})
		.get(
			"/api/v1/media/:id/tiles/:col/:row",
			async ({ params, actor, request }) => {
				const col = parseTileIndex(params.col);
				const row = parseTileIndex(params.row);
				if (col === null || row === null) {
					throw new MediaAssetNotFoundError("Media tile not found");
				}
				const result = await readUseCase.execute(actor, params.id, {
					kind: "tile",
					col,
					row,
				});
				return respondWithMedia(result, request);
			},
		)
		.get("/api/v1/media/:id", async ({ params, query, actor, request }) => {
			let target: MediaReadTarget = { kind: "original" };
			if (query.variant !== undefined) {
				const variant = MediaVariant.safeParse(query.variant);
				if (!variant.success) {
					throw validationFailed(variant.error);
				}
				target = { kind: "variant", variant: variant.data };
			}
			const result = await readUseCase.execute(actor, params.id, target);
			return respondWithMedia(result, request);
		});
}

/** 原图、派生图与瓦片共用的响应：OSS 302 跳转（不缓存）；本地支持单段 Range */
function respondWithMedia(result: ReadMediaResult, request: Request): Response {
	if (result.kind === "redirect") {
		return new Response(null, {
			status: 302,
			headers: {
				Location: result.url,
				"Cache-Control": "private, no-store",
			},
		});
	}

	const { data, mimeType } = result;
	const total = data.byteLength;
	const baseHeaders = {
		"Content-Type": mimeType,
		"Accept-Ranges": "bytes",
	};
	const range = parseByteRange(request.headers.get("range"), total);
	if (range === "unsatisfiable") {
		return new Response(null, {
			status: 416,
			headers: { ...baseHeaders, "Content-Range": `bytes */${total}` },
		});
	}
	if (range) {
		const chunk = data.subarray(range.start, range.end + 1);
		return new Response(chunk, {
			status: 206,
			headers: {
				...baseHeaders,
				"Content-Length": chunk.byteLength.toString(),
				"Content-Range": `bytes ${range.start}-${range.end}/${total}`,
			},
		});
	}
	return new Response(data, {
		headers: { ...baseHeaders, "Content-Length": total.toString() },
	});
}

/** 瓦片行列：非负十进制整数，否则按不存在处理 */
function parseTileIndex(raw: string): number | null {
	return /^\d{1,6}$/.test(raw) ? Number(raw) : null;
}

/**
 * 解析单段 `Range: bytes=a-b`（浏览器 <audio> 跳转与续传用）。
 * 没有或格式不认识时返回 null，按整文件响应；越界返回 "unsatisfiable"。
 */
function parseByteRange(
	header: string | null,
	total: number,
): { start: number; end: number } | "unsatisfiable" | null {
	const match = header?.match(/^bytes=(\d*)-(\d*)$/);
	if (!match || (match[1] === "" && match[2] === "")) {
		return null;
	}
	if (match[1] === "") {
		const suffix = Number(match[2]);
		if (suffix === 0) {
			return "unsatisfiable";
		}
		return { start: Math.max(0, total - suffix), end: total - 1 };
	}
	const start = Number(match[1]);
	if (start >= total) {
		return "unsatisfiable";
	}
	const end =
		match[2] === "" ? total - 1 : Math.min(Number(match[2]), total - 1);
	return end < start ? "unsatisfiable" : { start, end };
}
