import { AppError } from "@/platform/errors/app-error";

export class MapSceneNotFoundError extends AppError {
	constructor(message = "Map scene not found in this session") {
		super("MAP_SCENE_NOT_FOUND", message, 404);
	}
}

export class SceneDocNotFoundError extends AppError {
	constructor(message = "Scene document not found") {
		super("SCENE_DOC_NOT_FOUND", message, 404);
	}
}

export class SceneDocForbiddenError extends AppError {
	constructor(message = "Not allowed to change this scene document") {
		super("SCENE_DOC_FORBIDDEN", message, 403);
	}
}

export class SceneDocOutOfBoundsError extends AppError {
	constructor(message = "Position is outside the scene") {
		super("SCENE_DOC_OUT_OF_BOUNDS", message, 400);
	}
}

export class TokenMovementBlockedError extends AppError {
	constructor() {
		super("TOKEN_MOVEMENT_BLOCKED", "A wall blocks this movement", 400);
	}
}

export class DoorLockedError extends AppError {
	constructor() {
		super("DOOR_LOCKED", "This door is locked", 403);
	}
}

export class SceneDocInvalidError extends AppError {
	constructor(message: string) {
		super("VALIDATION_FAILED", message, 400);
	}
}

export class TokenSpawnInvalidError extends AppError {
	constructor(message: string) {
		super("TOKEN_SPAWN_INVALID", message, 400);
	}
}
