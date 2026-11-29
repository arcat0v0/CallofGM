import {
	ContentAttributionsResponse,
	ContentEntryDto,
	ContentEntryReadQuery,
	ContentEntryListQuery,
	ContentEntryListResponse,
	ContentPackDto,
	ContentPackInstallResponse,
	ContentPackManifest,
	ContentPackListResponse,
	UpdateContentPackRequest,
} from "@cogm/shared";
import { Elysia, t } from "elysia";
import type { Container } from "@/bootstrap/container";
import { AuthRequiredError, ForbiddenError } from "@/modules/identity";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import { assertTrustedOrigin } from "@/platform/security/origin";
import { clientIp } from "@/platform/security/request-ip";
import type { ContentImporter, ContentImportFile } from "../application/importers";
import { downloadPinnedContent } from "../application/remote-source";
import {
	GetContentEntryUseCase,
	ReadContentPackEntriesUseCase,
	SearchContentEntriesUseCase,
	ListContentAttributionsUseCase,
} from "../application/query-use-cases";
import {
	DeleteContentPackUseCase,
	InstallContentPackUseCase,
	ListContentPacksUseCase,
	SetContentPackEnabledUseCase,
} from "../application/use-cases";
import {
	ContentImporterNotFoundError,
	ContentPackInvalidError,
	ContentPackVersionConflictError,
	ContentPackNotFoundError,
	ContentPackTooLargeError,
} from "../domain/errors";

import { readBundledContentManifest, readBundledContentPack } from "../infrastructure/bundled-content-pack";

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

async function convertOnce(
	importer: ContentImporter,
	files: ContentImportFile[],
) {
	try {
		return await importer.convert(files);
	} catch (error) {
		if (error instanceof AppError) throw error;
		throw new ContentPackInvalidError(
			error instanceof Error ? error.message : "内容包转换失败",
		);
	}
}

function contentTypeFor(path: string): string {
	switch (path.split(".").pop()?.toLowerCase()) {
		case "png":
			return "image/png";
		case "jpg":
		case "jpeg":
			return "image/jpeg";
		case "webp":
			return "image/webp";
		case "gif":
			return "image/gif";
		case "avif":
			return "image/avif";
		default:
			return "application/octet-stream";
	}
}

export function createContentPackRoutes(container: Container) {
	const { contentPackRepo, contentAssetStore, contentImporters, authPlugin } =
		container;
	const installPack = new InstallContentPackUseCase(
		container.ruleRegistry,
		contentPackRepo,
		contentAssetStore,
		container.clock,
	);
	const listPacks = new ListContentPacksUseCase(contentPackRepo);
	const setEnabled = new SetContentPackEnabledUseCase(contentPackRepo);
	const deletePack = new DeleteContentPackUseCase(
		contentPackRepo,
		contentAssetStore,
	);
	const searchEntries = new SearchContentEntriesUseCase(
		contentPackRepo,
		container.ruleRegistry,
	);
	const getEntry = new GetContentEntryUseCase(
		contentPackRepo,
		container.ruleRegistry,
	);
	const readPackEntries = new ReadContentPackEntriesUseCase(contentPackRepo, container.ruleRegistry);
	const listAttributions = new ListContentAttributionsUseCase(contentPackRepo);
	const allowedOrigins = container.config.corsOrigins;
	// 安装与删除同时修改文件和数据库，依赖检查也须在同一个写入队列中执行。
	let writes = Promise.resolve();
	function write<T>(run: () => Promise<T>): Promise<T> {
		const result = writes.then(run);
		writes = result.then(() => {}, () => {});
		return result;
	}

	const requireAdmin = (
		actor: { type: string; role?: string; userId?: string } | null,
	): { userId: string } => {
		if (!actor || actor.type !== "user" || actor.role !== "admin") {
			throw new ForbiddenError("Administrators only");
		}
		return { userId: actor.userId ?? "" };
	};
	const requireLogin = (actor: { type: string } | null): void => {
		if (!actor) throw new AuthRequiredError();
	};

	return new Elysia()
		.use(authPlugin)
		// 公开：已安装内容包的授权署名（/credits 页面使用）
		.get("/api/v1/content/attributions", async ({ set }) => {
			set.headers["Cache-Control"] = "no-cache";
			return ContentAttributionsResponse.parse({
				items: await listAttributions.execute(),
			});
		})
		.get("/api/v1/content/entries", async ({ actor, query }) => {
			requireLogin(actor);
			const parsed = ContentEntryListQuery.safeParse(query);
			if (!parsed.success) throw validationFailed(parsed.error);
			return ContentEntryListResponse.parse(
				await searchEntries.execute(parsed.data),
			);
		})
		.get("/api/v1/content/packs/:packId/entries", async ({ actor, params, query }) => {
			requireLogin(actor);
			if (!container.requiredContentPacks.has(params.packId)) throw new ContentPackNotFoundError();
			const parsed = ContentEntryReadQuery.safeParse(query);
			if (!parsed.success) throw validationFailed(parsed.error);
			return ContentEntryListResponse.parse(await readPackEntries.execute(params.packId, parsed.data));
		})
		.get(
			"/api/v1/content/entries/:packId/:entryId",
			async ({ actor, params, query }) => {
				requireLogin(actor);
				const parsed = ContentEntryReadQuery.safeParse(query);
				if (!parsed.success) throw validationFailed(parsed.error);
				return ContentEntryDto.parse(
					await getEntry.execute(params.packId, params.entryId, parsed.data),
				);
			},
		)
		.get(
			"/api/v1/content/assets/:packId/*",
			async ({ actor, params, set }) => {
				requireLogin(actor);
				const pack = await contentPackRepo.findPack(params.packId);
				const path = pack?.enabled
					? await contentAssetStore.resolveAsset(
							params.packId,
							decodeURIComponent(params["*"] ?? ""),
						)
					: null;
				if (!path) throw new ContentPackNotFoundError();
				set.headers["Cache-Control"] = "private, max-age=300";
				set.headers["X-Content-Type-Options"] = "nosniff";
				return new Response(Bun.file(path), {
					headers: { "Content-Type": contentTypeFor(path) },
				});
			},
		)
		.get("/api/v1/admin/content-packs", async ({ actor }) => {
			requireAdmin(actor);
			const bundled = await Promise.all([...container.bundledContentPacks.values()].map(readBundledContentManifest));
			const items = await listPacks.execute();
			return ContentPackListResponse.parse({
				items: items.map((pack) => ({ ...pack, required: container.requiredContentPacks.has(pack.id) })),
				bundled: bundled.filter((pack) => !items.some((item) => item.id === pack.id && Bun.semver.order(item.version, pack.version) >= 0)),
			});
		})
		.get("/api/v1/admin/content-importers", async ({ actor }) => {
			requireAdmin(actor);
			return {
				items: contentImporters.list().map((importer) => ({
					id: importer.id,
					label: importer.label,
					ruleId: importer.ruleId,
					remote: importer.remoteSource !== undefined,
				})),
			};
		})
		.post("/api/v1/admin/content-packs/bundled/:id", async ({ actor, params, request }) => {
			const admin = requireAdmin(actor);
			assertTrustedOrigin(request, allowedOrigins, container.config.trustProxy);
			const directory = container.bundledContentPacks.get(params.id);
			if (!directory) throw new ContentPackNotFoundError();
			if (container.requiredContentPacks.has(params.id)) throw new ContentPackVersionConflictError("Required pack is installed at startup");
			const converted = await readBundledContentPack(directory);
			return ContentPackInstallResponse.parse(await write(() => installPack.execute({ converted, installedBy: admin.userId })));
		})
		.post(
			"/api/v1/admin/content-packs",
			async ({ actor, body, request, server }) => {
				const admin = requireAdmin(actor);
				assertTrustedOrigin(
					request,
					allowedOrigins,
					container.config.trustProxy,
				);
				container.httpLimits.uploadRateLimiter.assert(
					clientIp(request, server, container.config.trustProxy),
				);
				const uploads = [...(body.file ? [body.file] : []), ...(body.files ?? [])];
				if (!uploads.length) throw new ContentPackInvalidError("缺少导入文件");
				if (uploads.reduce((size, file) => size + file.size, 0) > MAX_UPLOAD_BYTES)
					throw new ContentPackTooLargeError();
				const files = await Promise.all(uploads.map(async (file) => ({
					name: file.name || "upload",
					data: new Uint8Array(await file.arrayBuffer()),
				})));
				const importer = contentImporters.find(files);
				if (!importer) throw new ContentImporterNotFoundError();
				const converted = await convertOnce(importer, files);
				const manifest = ContentPackManifest.safeParse(converted.manifest);
				if (manifest.success && container.requiredContentPacks.has(manifest.data.id))
					throw new ContentPackVersionConflictError("Required pack is installed at startup");
				return ContentPackInstallResponse.parse(
					await write(() => installPack.execute({
						converted,
						installedBy: admin.userId,
					})),
				);
			},
			{ body: t.Object({ file: t.Optional(t.File()), files: t.Optional(t.Files({ maxItems: 5000 })) }) },
		)
		.post(
			"/api/v1/admin/content-importers/:id/install",
			async ({ actor, params, request, server }) => {
				const admin = requireAdmin(actor);
				assertTrustedOrigin(
					request,
					allowedOrigins,
					container.config.trustProxy,
				);
				container.httpLimits.uploadRateLimiter.assert(
					clientIp(request, server, container.config.trustProxy),
				);
				const importer = contentImporters
					.list()
					.find((item) => item.id === params.id && item.remoteSource);
				if (!importer?.remoteSource) throw new ContentImporterNotFoundError();
				const data = await downloadPinnedContent(
					importer.remoteSource.url,
					MAX_UPLOAD_BYTES,
				);
				const converted = await convertOnce(importer, [
					{ name: `${importer.id}.zip`, data },
				]);
				return ContentPackInstallResponse.parse(
					await write(() => installPack.execute({ converted, installedBy: admin.userId })),
				);
			},
		)
		.patch(
			"/api/v1/admin/content-packs/:id",
			async ({ actor, params, body, request }) => {
				requireAdmin(actor);
				assertTrustedOrigin(
					request,
					allowedOrigins,
					container.config.trustProxy,
				);
				const parsed = UpdateContentPackRequest.safeParse(body);
				if (!parsed.success) throw validationFailed(parsed.error);
				if (!parsed.data.enabled && container.requiredContentPacks.has(params.id))
					throw new ContentPackVersionConflictError("Required pack must stay enabled");
				return ContentPackDto.parse(
					await write(() => setEnabled.execute(params.id, parsed.data.enabled, parsed.data.priority)),
				);
			},
		)
		.delete(
			"/api/v1/admin/content-packs/:id",
			async ({ actor, params, request }) => {
				requireAdmin(actor);
				assertTrustedOrigin(
					request,
					allowedOrigins,
					container.config.trustProxy,
				);
				if (container.requiredContentPacks.has(params.id)) throw new ContentPackVersionConflictError("Required pack must stay installed");
				await write(() => deletePack.execute(params.id));
				return { success: true };
			},
		);
}
