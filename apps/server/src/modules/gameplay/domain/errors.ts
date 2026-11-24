import { AppError } from "@/platform/errors/app-error";

export class CheckRequestNotFoundError extends AppError {
	constructor(message = "Check request not found") {
		super("CHECK_REQUEST_NOT_FOUND", message, 404);
	}
}

export class CheckRequestAlreadyResolvedError extends AppError {
	constructor(message = "Check request has already been resolved") {
		super("CHECK_REQUEST_ALREADY_RESOLVED", message, 409);
	}
}
