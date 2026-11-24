import { AppError } from "@/platform/errors/app-error";

export class ContentPackNotFoundError extends AppError {
	constructor(message = "Content pack not found") {
		super("CONTENT_PACK_NOT_FOUND", message, 404);
	}
}

export class ContentEntryNotFoundError extends AppError {
	constructor(message = "Content entry not found") {
		super("CONTENT_ENTRY_NOT_FOUND", message, 404);
	}
}

/** 包格式、清单或条目校验失败；metadata.report 携带逐条失败明细（整包拒绝，不做部分安装） */
export class ContentPackInvalidError extends AppError {
	constructor(
		message = "Content pack is invalid",
		metadata: Record<string, unknown> = {},
	) {
		super("CONTENT_PACK_INVALID", message, 400, metadata);
	}
}

export class ContentPackRuleUnsupportedError extends AppError {
	constructor(message = "The rule system does not accept content packs") {
		super("CONTENT_PACK_RULE_UNSUPPORTED", message, 400);
	}
}

export class ContentPackVersionConflictError extends AppError {
	constructor(
		message = "Content pack version must be greater than the installed version",
	) {
		super("CONTENT_PACK_VERSION_CONFLICT", message, 409);
	}
}

export class ContentPackInUseError extends AppError {
	constructor(
		message = "Content pack is still overlaid by other packs",
		metadata: Record<string, unknown> = {},
	) {
		super("CONTENT_PACK_IN_USE", message, 409, metadata);
	}
}

export class ContentPackTooLargeError extends AppError {
	constructor(message = "Content pack exceeds the size limit") {
		super("CONTENT_PACK_TOO_LARGE", message, 413);
	}
}

export class ContentImporterNotFoundError extends AppError {
	constructor(message = "No importer accepts this file") {
		super("CONTENT_IMPORTER_NOT_FOUND", message, 400);
	}
}
