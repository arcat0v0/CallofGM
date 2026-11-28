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
	const readPackEntries = new ReadContentPackEntriesUseCase(contentPackRepo);
