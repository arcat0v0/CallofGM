import {
	extractSessionReference,
	isSixHexSessionReference,
} from "@cogm/shared";
import { ModuleNotFoundError } from "@/modules/catalog";
import { CharacterNotFoundError } from "@/modules/characters";
import type { SessionEventBus } from "@/modules/realtime";
import type { TransactionRunner } from "@/platform/db/transaction";
import type { Clock, IdGenerator } from "@/platform/ports";
import type { RuleRegistry } from "@/rules/registry";
import {
	CharacterAlreadyParticipatingError,
	CharacterNotInModuleError,
	SeatAlreadyClaimedError,
	SessionCharacterNotClaimableError,
	SessionKickedError,
	SessionNotFoundError,
	SessionReferenceAmbiguousError,
	SessionStateInvalidError,
} from "../domain/errors";
import { SessionLifecycle } from "../domain/session-lifecycle";
import type {
	HolderKind,
	SeatHolderInput,
	SessionCharacterOwnerState,
	SessionCharacterReviewState,
	SessionsRepository,
} from "./ports";
import { holderKeyOf } from "./ports";

function normaliseSessionName(name: string | null | undefined): string | null {
	if (typeof name !== "string") {
		return null;
	}
	const trimmed = name.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function resolvedHolder(holder: SeatHolderInput) {
	return {
		holderKind: holder.holderKind,
		playerId: holder.holderKind === "anonymous" ? holder.playerId : null,
		userId: holder.holderKind === "user" ? holder.userId : null,
	};
}

export function isSessionCharacterClaimable(
	review: SessionCharacterReviewState | undefined,
	owner: SessionCharacterOwnerState | undefined,
	viewerUserId: string | null,
): boolean {
	if (review) {
		const isCurrentApproved =
			review.status === "approved" &&
			!review.characterDeleted &&
			review.currentSheetVersion !== null &&
			review.submittedSheetVersion === review.currentSheetVersion;
		if (!isCurrentApproved) {
			return false;
		}
		return viewerUserId === null || review.submittedByUserId === viewerUserId;
	}
	if (!owner || owner.characterDeleted) {
		return false;
	}
	if (viewerUserId === null) {
		return true;
	}
	if (owner.ownerRole === "gm" && owner.ownerKind === "gm") {
		return true;
	}
	return owner.ownerId === viewerUserId;
}

export async function resolveSessionClaimableCharacterIds(
	repo: SessionsRepository,
	sessionId: string,
	characterIds: string[],
	viewerUserId: string | null,
): Promise<Set<string>> {
	const binding = viewerUserId
		? await repo.findSessionSubmission(sessionId, viewerUserId)
		: null;
	if (binding) {
		characterIds = characterIds.filter((id) => id === binding.characterId);
	}
	if (characterIds.length === 0) {
		return new Set();
	}
	const reviewStates = await repo.findSessionReviewStates(
		sessionId,
		characterIds,
	);
	const unreviewedIds = characterIds.filter(
		(characterId) => !reviewStates.has(characterId),
	);
	const ownerStates =
		unreviewedIds.length > 0
			? await repo.findCharacterOwners(unreviewedIds)
			: new Map();
	const claimable = new Set<string>();
	for (const characterId of characterIds) {
		if (
			isSessionCharacterClaimable(
				reviewStates.get(characterId),
				ownerStates.get(characterId),
				viewerUserId,
			)
		) {
			claimable.add(characterId);
		}
	}
	return claimable;
}

export async function resolveAutomaticSessionCharacterId(
	repo: SessionsRepository,
	sessionId: string,
	userId: string,
	allowUnassigned: boolean,
): Promise<string | null> {
	const openIds = (await repo.findSessionCharactersWithClaims(sessionId))
		.filter((entry) => entry.kind === "pc" && entry.claim === null)
		.map((entry) => entry.characterId);
	if (openIds.length === 0) return null;

	const binding = await repo.findSessionSubmission(sessionId, userId);
	if (binding) {
		if (!openIds.includes(binding.characterId)) return null;
		const reviews = await repo.findSessionReviewStates(sessionId, [
			binding.characterId,
		]);
		return isSessionCharacterClaimable(
			reviews.get(binding.characterId),
			undefined,
			userId,
		)
			? binding.characterId
			: null;
	}

	const reviews = await repo.findSessionReviewStates(sessionId, openIds);
	const unreviewedIds = openIds.filter((id) => !reviews.has(id));
	const owners = await repo.findCharacterOwners(unreviewedIds);
	const ownedIds = unreviewedIds.filter((id) => {
		const owner = owners.get(id);
		return owner?.ownerId === userId && !owner.characterDeleted;
	});
	if (ownedIds.length > 0 || !allowUnassigned) {
		return ownedIds.length === 1 ? (ownedIds[0] ?? null) : null;
	}

	const availableIds = unreviewedIds.filter((id) =>
		isSessionCharacterClaimable(undefined, owners.get(id), userId),
	);
	return availableIds.length === 1 ? (availableIds[0] ?? null) : null;
}

export class CreateSessionUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly ruleRegistry: RuleRegistry,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		ownerId: string;
		moduleId: string;
		characterIds: string[];
		name?: string;
		diceSkin?: "olive" | "bone";
		status?: "waiting" | "preparing";
	}) {
		const moduleRecord = await this.repo.findModuleById(input.moduleId);
		if (!moduleRecord || moduleRecord.ownerId !== input.ownerId) {
			throw new ModuleNotFoundError();
		}

		if (new Set(input.characterIds).size !== input.characterIds.length) {
			throw new CharacterAlreadyParticipatingError(
				"Duplicate character IDs provided",
			);
		}

		const loadedCharacters = await this.repo.findCharactersByIds(
			input.characterIds,
		);
		if (loadedCharacters.length !== input.characterIds.length) {
			throw new CharacterNotFoundError("One or more characters not found");
		}
		if (
			loadedCharacters.some(
				(character) => character.ruleId !== moduleRecord.ruleId,
			)
		) {
			throw new SessionStateInvalidError(
				"Every character must use the module's rule system",
			);
		}
		if (input.characterIds.length > 0) {
			const linkedIds = await this.repo.findLinkedCharacterIds(
				input.moduleId,
				input.characterIds,
			);
			if (linkedIds.length !== input.characterIds.length) {
				throw new CharacterNotInModuleError();
			}
		}

		const sessionId = this.idGenerator.nextId();
		const now = this.clock.nowEpochMs();

		const session = {
			id: sessionId,
			ownerId: input.ownerId,
			name: normaliseSessionName(input.name),
			moduleId: input.moduleId,
			ruleId: moduleRecord.ruleId,
			status: input.status ?? ("waiting" as const),
			phase: "free_discussion" as const,
			currentSceneId: null,
			currentSessionSceneId: null,
			ruleStateJson: null,
			lastEventId: 0,
			sharePcSheets: 1,
			obSeePcState: 1,
			diceSkin: input.diceSkin ?? "olive",
			allowPlayerDrawings: 1,
			shareCursors: 1,
			showMapPortraits: 0,
			portraitLayout: "auto",
			voiceLimit: null,
			portraitScale: "md",
			stageCompositionJson: null,
			stagePresetsJson: null,
			growthConfirmedAt: null,
			deletedAt: null,
			createdAt: now,
		};

		const ruleSystem = this.ruleRegistry.get(moduleRecord.ruleId);

		const sessionChars = loadedCharacters.map((char) => {
			const parsedSheet = ruleSystem.characterSheetSchema.parse(
				JSON.parse(char.sheetJson),
			);
			const initialState = ruleSystem.initializeSessionState(parsedSheet, {
				sessionId,
				characterId: char.id,
			});

			return {
				id: this.idGenerator.nextId(),
				sessionId,
				characterId: char.id,
				kind: char.kind,
				name: char.name,
				background: char.background,
				ruleId: char.ruleId,
				sheetJson: char.sheetJson,
				baseSheetVersion: char.sheetVersion,
				baseProfileVersion: char.profileVersion,
				currentExpressionKey: null,
				stateJson: JSON.stringify(initialState),
				createdAt: now,
			};
		});

		const checkpoint = {
			phase: session.phase,
			currentSceneId: session.currentSceneId,
			characters: sessionChars.map((character) => ({
				characterId: character.characterId,
				kind: character.kind,
				currentExpressionKey: character.currentExpressionKey,
				stateJson: character.stateJson,
				name: character.name,
				background: character.background,
				sheetJson: character.sheetJson,
				baseSheetVersion: character.baseSheetVersion,
				baseProfileVersion: character.baseProfileVersion,
			})),
			checkRequests: [],
			handoutGrants: [],
		};

		await this.repo.createSession(session, sessionChars, {
			id: this.idGenerator.nextId(),
			eventId: 0,
			stateJson: JSON.stringify(checkpoint),
			createdAt: now,
		});

		return { session, characters: sessionChars };
	}
}

export class AddSessionCharacterUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly ruleRegistry: RuleRegistry,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: { sessionId: string; characterId: string }) {
		const snapshot = await this.prepareSnapshot(input);
		await this.repo.saveSessionCharacterSnapshot(snapshot);
		return {
			sessionId: snapshot.sessionId,
			characterId: snapshot.characterId,
			baseSheetVersion: snapshot.baseSheetVersion,
		};
	}

	async prepareSnapshot(input: { sessionId: string; characterId: string }) {
		const session = await this.repo.findSessionById(input.sessionId);
		if (!session) {
			throw new SessionNotFoundError();
		}
		const [character] = await this.repo.findCharactersByIds([
			input.characterId,
		]);
		if (!character) {
			throw new CharacterNotFoundError(
				"Character not found or already deleted",
			);
		}
		if (character.ruleId !== session.ruleId) {
			throw new SessionStateInvalidError(
				"Character rule does not match this session",
			);
		}

		const ruleSystem = this.ruleRegistry.get(session.ruleId);
		const parsedSheet = ruleSystem.characterSheetSchema.parse(
			JSON.parse(character.sheetJson),
		);
		const initialState = ruleSystem.initializeSessionState(parsedSheet, {
			sessionId: session.id,
			characterId: character.id,
		});
		const now = this.clock.nowEpochMs();

		return {
			id: this.idGenerator.nextId(),
			sessionId: session.id,
			characterId: character.id,
			kind: character.kind,
			name: character.name,
			background: character.background,
			ruleId: character.ruleId,
			sheetJson: character.sheetJson,
			baseSheetVersion: character.sheetVersion,
			baseProfileVersion: character.profileVersion,
			currentExpressionKey: null,
			stateJson: JSON.stringify(initialState),
			createdAt: now,
		};
	}
}

export class ClaimSeatUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
		private readonly onClaimReplaced?: (input: {
			sessionId: string;
			holder: SeatHolderInput;
		}) => void,
	) {}

	async execute(input: {
		sessionId: string;
		holder: SeatHolderInput;
		role: "pc" | "ob";
		characterId?: string;
	}) {
		const session = await this.repo.findSessionById(input.sessionId);
		if (!session) {
			throw new SessionNotFoundError();
		}
		const activeKick = await this.repo.findActiveSessionKick(
			input.sessionId,
			input.holder,
		);
		if (activeKick) {
			throw new SessionKickedError();
		}
		new SessionLifecycle(session).assertCanClaimSeat(input.role);

		if (input.role === "pc") {
			if (input.holder.holderKind !== "user" || !input.holder.userId) {
				throw new SessionStateInvalidError("PC seats require a player account");
			}
			if (!input.characterId) {
				throw new SessionStateInvalidError(
					"Character ID is required for pc role",
				);
			}

			const kind = await this.repo.findSessionCharacterKind(
				input.sessionId,
				input.characterId,
			);
			if (!kind) {
				throw new CharacterNotFoundError(
					"Character not participating in this session",
				);
			}
			if (kind !== "pc") {
				throw new SessionStateInvalidError("Only PC seats can be claimed");
			}

			const activeClaim = await this.repo.findActiveClaimByCharacterId(
				input.sessionId,
				input.characterId,
			);
			if (activeClaim) {
				const sameHolder =
					input.holder.holderKind === "user"
						? activeClaim.userId === input.holder.userId
						: activeClaim.playerId === input.holder.playerId;
				if (!sameHolder) {
					throw new SeatAlreadyClaimedError(
						"This character's seat is already claimed",
					);
				}
			}

			const claimableIds = await resolveSessionClaimableCharacterIds(
				this.repo,
				input.sessionId,
				[input.characterId],
				input.holder.userId,
			);
			if (!claimableIds.has(input.characterId)) {
				throw new SessionCharacterNotClaimableError();
			}
		}

		const now = this.clock.nowEpochMs();
		const previousClaim = await this.repo.findActiveClaimByHolder(
			input.sessionId,
			input.holder,
		);

		const claim = {
			id: this.idGenerator.nextId(),
			sessionId: input.sessionId,
			...resolvedHolder(input.holder),
			role: input.role,
			characterId: input.role === "pc" ? input.characterId || null : null,
			releasedAt: null,
			createdAt: now,
		};

		const claimed = await this.repo.replaceHolderClaim(claim, now);
		if (!claimed) {
			throw new SeatAlreadyClaimedError(
				"This character's seat is already claimed",
			);
		}
		if (previousClaim) {
			this.onClaimReplaced?.({
				sessionId: input.sessionId,
				holder: input.holder,
			});
		}
		return claim;
	}
}

export class GmAssignClaimUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly idGenerator: IdGenerator,
		private readonly clock: Clock,
	) {}

	async execute(input: {
		ownerId: string;
		sessionId: string;
		holder: SeatHolderInput;
		characterId: string;
	}) {
		const session = await this.repo.findSessionById(input.sessionId);
		if (!session || session.ownerId !== input.ownerId) {
			throw new SessionNotFoundError();
		}
		new SessionLifecycle(session).assertCanModifyRosterOrSync("assign-pc");
		const activeKick = await this.repo.findActiveSessionKick(
			input.sessionId,
			input.holder,
		);
		if (activeKick) {
			throw new SessionKickedError();
		}

		const kind = await this.repo.findSessionCharacterKind(
			input.sessionId,
			input.characterId,
		);
		if (!kind) {
			throw new CharacterNotFoundError(
				"Character not participating in this session",
			);
		}
		if (kind !== "pc") {
			throw new SessionStateInvalidError("Only PC seats can be assigned");
		}

		const now = this.clock.nowEpochMs();
		const claim = {
			id: this.idGenerator.nextId(),
			sessionId: input.sessionId,
			...resolvedHolder(input.holder),
			role: "pc" as const,
			characterId: input.characterId,
			releasedAt: null,
			createdAt: now,
		};

		const { displacedHolderKeys } = await this.repo.forceReplaceHolderClaim(
			claim,
			now,
		);
		return { claim, displacedHolderKeys };
	}
}

export class ReleaseSeatUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly clock: Clock,
	) {}

	async execute(input: { sessionId: string; holder: SeatHolderInput }) {
		const session = await this.repo.findSessionById(input.sessionId);
		if (!session) {
			throw new SessionNotFoundError();
		}
		const now = this.clock.nowEpochMs();
		await this.repo.releaseHolderClaims(input.sessionId, input.holder, now);
		return { success: true };
	}
}

export class UpdateSessionStatusUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly transactionRunner: TransactionRunner,
		private readonly eventBus: SessionEventBus,
		private readonly afterEnded?: (sessionId: string) => void,
	) {}

	async execute(input: {
		ownerId: string;
		sessionId: string;
		status: "waiting" | "preparing" | "active" | "ended";
	}) {
		const { session, staged, ended } = await this.transactionRunner.run(
			async (tx) => {
				const current = await this.repo.findSessionById(input.sessionId, tx);
				if (!current || current.ownerId !== input.ownerId) {
					throw new SessionNotFoundError();
				}
				const lifecycle = new SessionLifecycle(current);
				if (lifecycle.assertCanTransitionStatus(input.status) === "noop") {
					return {
						session: current,
						staged: { sessionId: input.sessionId, outboxIds: [], entries: [] },
						ended: false,
					};
				}
				await this.repo.updateSession(
					input.sessionId,
					{ status: input.status },
					tx,
				);
				const stagedEvents = await this.eventBus.stage(tx, input.sessionId, [
					{
						type: "session:status-changed",
						payload: { status: input.status },
						visibility: { type: "public" },
					},
				]);
				return {
					session: { ...current, status: input.status },
					staged: stagedEvents,
					ended: input.status === "ended",
				};
			},
		);

		await this.eventBus.deliver(staged);
		if (ended) {
			this.afterEnded?.(input.sessionId);
		}
		return session;
	}
}

export class UpdateSessionPhaseUseCase {
	constructor(
		private readonly repo: SessionsRepository,
		private readonly transactionRunner: TransactionRunner,
		private readonly eventBus: SessionEventBus,
	) {}

	async execute(input: {
		ownerId: string;
		sessionId: string;
		phase:
			| "free_discussion"
			| "performance_time"
			| "forced_cg"
			| "free_performance";
	}) {
		const { session, staged } = await this.transactionRunner.run(async (tx) => {
			const current = await this.repo.findSessionById(input.sessionId, tx);
			if (!current || current.ownerId !== input.ownerId) {
				throw new SessionNotFoundError();
			}
			new SessionLifecycle(current).assertCanChangePhase();
			await this.repo.updateSession(
				input.sessionId,
				{ phase: input.phase },
				tx,
			);
			const stagedEvents = await this.eventBus.stage(tx, input.sessionId, [
				{
					type: "session:phase-changed",
					payload: { phase: input.phase },
					visibility: { type: "public" },
				},
			]);
			return {
				session: { ...current, phase: input.phase },
				staged: stagedEvents,
			};
		});
		await this.eventBus.deliver(staged);
		return session;
	}
}

export class GetSessionSnapshotUseCase {
	constructor(private readonly repo: SessionsRepository) {}
	async execute(sessionId: string) {
		const session = await this.repo.findSessionById(sessionId);
		if (!session) {
			throw new SessionNotFoundError();
		}
		const characters =
			await this.repo.findSessionCharactersWithClaims(sessionId);
		return { session, characters };
	}
}

export class RenameSessionUseCase {
	constructor(private readonly repo: SessionsRepository) {}

	async execute(input: {
		ownerId: string;
		sessionId: string;
		name: string | null;
	}) {
		const session = await this.repo.findSessionById(input.sessionId);
		if (!session || session.ownerId !== input.ownerId) {
			throw new SessionNotFoundError();
		}
		const name = normaliseSessionName(input.name);
		await this.repo.updateSession(input.sessionId, { name });
		return { ...session, name };
	}
}

export class ResolveSessionReferenceUseCase {
	constructor(private readonly repo: SessionsRepository) {}

	async execute(reference: string): Promise<{ sessionId: string }> {
		const trimmed = reference.trim();
		if (!trimmed) {
			throw new SessionNotFoundError();
		}

		const exact = await this.repo.findActiveSessionById(trimmed);
		if (exact) {
			return { sessionId: exact.id };
		}

		const extracted = extractSessionReference(trimmed);
		if (!extracted) {
			throw new SessionNotFoundError();
		}
		if (extracted !== trimmed) {
			const extractedExact = await this.repo.findActiveSessionById(extracted);
			if (extractedExact) {
				return { sessionId: extractedExact.id };
			}
		}

		if (!isSixHexSessionReference(extracted)) {
			throw new SessionNotFoundError();
		}

		const matches = await this.repo.findActiveSessionIdsByPrefix(extracted, 2);
		const [match] = matches;
		if (!match) {
			throw new SessionNotFoundError();
		}
		if (matches.length > 1) {
			throw new SessionReferenceAmbiguousError();
		}
		return { sessionId: match };
	}
}

export type { HolderKind, SeatHolderInput };
export { CharacterAlreadyParticipatingError, holderKeyOf };
