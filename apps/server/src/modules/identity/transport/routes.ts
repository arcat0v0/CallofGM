import {
	BanPlayerRequest,
	BlacklistEntryDto,
	ChangePasswordRequest,
	CreatePlayerAccountRequest,
	LoginRequest,
	SessionCloseCode,
	UnbanFingerprintRequest,
	UpdateProfileRequest,
	UserDto,
} from "@cogm/shared";
import { Elysia } from "elysia";
import { z } from "zod";
import type { Container } from "@/bootstrap/container";
import { PlayerNotFoundError } from "@/modules/moderation";
import { AppError } from "@/platform/errors/app-error";
import { validationFailed } from "@/platform/errors/validation";
import { logger } from "@/platform/logging/logger";
import { assertTrustedOrigin } from "@/platform/security/origin";
import { clientIp } from "@/platform/security/request-ip";
import { requireGm } from "../application/guards";
import { PlayerIdentityUseCase } from "../application/player-identity";
import {
	ChangeOwnPasswordUseCase,
	CreateUserUseCase,
	type LoginResult,
	LoginUseCase,
} from "../application/user-accounts";
import {
	AuthRequiredError,
	InvalidPasswordError,
	isPasswordFieldFailure,
} from "../domain/errors";
import {
	PLAYER_COOKIE,
	readBearer,
	readCookie,
	SESSION_COOKIE,
	userSessionCookie,
} from "./auth-middleware";

export function createIdentityRoutes(container: Container) {
	const { identityRepo: repo, moderationRepo, authPlugin } = container;
	const createUser = new CreateUserUseCase(
		container.idGenerator,
		container.clock,
		repo,
	);
	const loginUseCase = new LoginUseCase(
		container.idGenerator,
		container.clock,
		repo,
	);
	const changePasswordUseCase = new ChangeOwnPasswordUseCase(
		container.clock,
		repo,
	);
	const playerIdentityUseCase = new PlayerIdentityUseCase(
		container.idGenerator,
		container.clock,
		repo,
	);

	const assertOrigin = (request: Request) => {
		const security = container.siteSettings.getSecurityConfig();
		assertTrustedOrigin(request, security.corsOrigins, security.trustProxy);
	};
	const requestIp = (
		request: Request,
		server: Parameters<typeof clientIp>[1],
	) =>
		clientIp(
			request,
			server,
			container.siteSettings.getSecurityConfig().trustProxy,
		);

	return new Elysia()
		.use(authPlugin)
		.post("/api/v1/auth/login", async ({ body, cookie, request, server }) => {
			assertOrigin(request);
			container.httpLimits.loginRateLimiter.assert(requestIp(request, server));

			const parsed = LoginRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}

			let result: LoginResult;
			try {
				result = await loginUseCase.execute(
					parsed.data.username,
					parsed.data.password,
				);
			} catch (err) {
				logger.audit("auth.login.failed", {
					ip: requestIp(request, server),
				});
				throw err;
			}

			for (const replacedId of result.replacedSessionIds) {
				container.connectionRegistry.closeLoginSessionConnections(replacedId);
			}
			container.connectionRegistry.closeUserConnections(
				result.user.id,
				undefined,
				SessionCloseCode.loginRevoked,
				"session replaced",
			);

			cookie?.[SESSION_COOKIE]?.set(
				userSessionCookie(
					result.sessionToken,
					result.expiresAt,
					container.config.environment === "production",
				),
			);

			logger.audit("auth.login.ok", { role: result.user.role });
			return {
				...(container.config.environment === "production"
					? {}
					: { sessionToken: result.sessionToken }),
				userId: result.user.id,
				username: result.user.username,
				displayName: result.user.displayName ?? null,
				role: result.user.role,
				expiresAt: result.expiresAt,
			};
		})
		.post("/api/v1/auth/logout", async ({ actor, request, cookie }) => {
			assertOrigin(request);
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			await repo.revokeSession(
				actor.loginSessionId,
				container.clock.nowEpochMs(),
			);
			cookie?.[SESSION_COOKIE]?.remove();
			logger.audit("auth.logout");
			return { success: true };
		})
		.get("/api/v1/auth/me", ({ actor }) => {
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			return {
				type: "user" as const,
				userId: actor.userId,
				username: actor.username,
				displayName: actor.displayName ?? null,
				role: actor.role,
			};
		})
		.put("/api/v1/auth/profile", async ({ actor, body, request }) => {
			assertOrigin(request);
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			const parsed = UpdateProfileRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}
			await repo.updateUser(actor.userId, {
				displayName: parsed.data.displayName,
				updatedAt: container.clock.nowEpochMs(),
			});
			return {
				type: "user" as const,
				userId: actor.userId,
				username: actor.username,
				role: actor.role,
				displayName: parsed.data.displayName,
			};
		})
		.get("/api/v1/gm/player-accounts", async ({ actor }) => {
			const gm = requireGm(actor);
			const players = await repo.listPlayersCreatedUnderGm(gm.userId);
			return { items: players.map((player) => UserDto.parse(player)) };
		})
		.post("/api/v1/gm/player-accounts", async ({ actor, body, request }) => {
			assertOrigin(request);
			const gm = requireGm(actor);
			const parsed = CreatePlayerAccountRequest.safeParse(body);
			if (!parsed.success) {
				if (isPasswordFieldFailure(parsed.error)) {
					throw new InvalidPasswordError();
				}
				throw validationFailed(parsed.error);
			}
			const player = await createUser.execute({
				...parsed.data,
				role: "pl",
				createdUnderGmId: gm.userId,
			});
			logger.audit("gm.player_account.created", {
				gmId: gm.userId,
				userId: player.id,
			});
			return UserDto.parse(player);
		})
		.put("/api/v1/auth/password", async ({ actor, body, request, cookie }) => {
			assertOrigin(request);
			if (!actor || actor.type !== "user") {
				throw new AuthRequiredError();
			}
			const parsed = ChangePasswordRequest.safeParse(body);
			if (!parsed.success) {
				if (isPasswordFieldFailure(parsed.error, "newPassword")) {
					throw new InvalidPasswordError();
				}
				throw validationFailed(parsed.error);
			}
			await changePasswordUseCase.execute({
				userId: actor.userId,
				currentSessionId: actor.loginSessionId,
				currentPassword: parsed.data.currentPassword,
				newPassword: parsed.data.newPassword,
			});
			logger.audit("auth.password.changed", { userId: actor.userId });
			void cookie;
			return { success: true };
		})
		.get("/api/v1/gm/blacklist", async ({ actor }) => {
			requireGm(actor);
			return z
				.array(BlacklistEntryDto)
				.parse(await repo.listBlacklistEntries());
		})
		.post("/api/v1/gm/blacklist", async ({ actor, body, request }) => {
			assertOrigin(request);
			requireGm(actor);
			const parsed = BanPlayerRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}
			let fingerprintHash: string;
			let playerId: string | null = null;
			let userId: string | null = null;
			let displayName: string | null = null;
			if (parsed.data.userId) {
				const context = await moderationRepo.findUserBanContext(
					parsed.data.userId,
				);
				if (!context) {
					throw new PlayerNotFoundError();
				}
				fingerprintHash =
					context.fingerprintHash || `user:${parsed.data.userId}`;
				userId = parsed.data.userId;
				displayName = context.displayName;
			} else if (parsed.data.playerId) {
				const context = await moderationRepo.findPlayerBanContext(
					parsed.data.playerId,
				);
				if (!context) {
					throw new PlayerNotFoundError();
				}
				fingerprintHash = context.fingerprintHash;
				playerId = parsed.data.playerId;
				displayName = context.displayName;
			} else if (parsed.data.fingerprintHash) {
				fingerprintHash = parsed.data.fingerprintHash;
			} else {
				throw new AppError(
					"VALIDATION_FAILED",
					"playerId, userId or fingerprintHash is required",
					400,
				);
			}
			const now = container.clock.nowEpochMs();
			const expiresAt = parsed.data.durationSeconds
				? now + parsed.data.durationSeconds * 1000
				: null;
			await moderationRepo.upsertBlacklistEntry({
				id: container.idGenerator.nextId(),
				fingerprintHash,
				playerId,
				userId,
				displayName,
				reason: parsed.data.reason,
				expiresAt,
				createdAt: now,
			});
			if (playerId)
				container.connectionRegistry.closePlayerConnections(playerId);
			if (userId)
				container.connectionRegistry.closeUserConnections(
					userId,
					undefined,
					4000,
					"banned",
				);
			logger.audit("gm.blacklist.ban", { playerId, userId });
			return {
				banned: userId ?? playerId,
				permanent: expiresAt === null,
				fingerprintHash,
			};
		})
		.post("/api/v1/gm/blacklist/unban", async ({ actor, body, request }) => {
			assertOrigin(request);
			requireGm(actor);
			const parsed = UnbanFingerprintRequest.safeParse(body);
			if (!parsed.success) {
				throw validationFailed(parsed.error);
			}
			const removed = await moderationRepo.deleteBlacklistEntry(parsed.data);
			logger.audit("gm.blacklist.unban", {
				fingerprintHash: parsed.data.fingerprintHash,
				removed,
			});
			return { removed };
		})
		.get("/api/v1/player/me", ({ actor }) => {
			if (!actor || actor.type !== "player") {
				throw new AuthRequiredError();
			}
			return { playerId: actor.playerId };
		})
		.post(
			"/api/v1/player/identity",
			async ({ body, cookie, request, server }) => {
				assertOrigin(request);
				container.httpLimits.identityRateLimiter.assert(
					requestIp(request, server),
				);

				const payload = body as Record<string, unknown> | null;
				const fingerprint = payload?.fingerprint;
				const token = payload?.token;

				if (typeof fingerprint !== "string" || fingerprint.trim() === "") {
					throw new AppError(
						"VALIDATION_FAILED",
						"Fingerprint is required",
						400,
					);
				}
				if (token !== undefined && typeof token !== "string") {
					throw new AppError(
						"VALIDATION_FAILED",
						"Token must be a string",
						400,
					);
				}

				const result = await playerIdentityUseCase.execute(fingerprint, token);

				cookie?.[PLAYER_COOKIE]?.set({
					value: result.token,
					httpOnly: true,
					secure: container.config.environment === "production",
					sameSite: "strict",
					path: "/",
					expires: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
				});

				return {
					playerId: result.playerId,
					...(container.config.environment === "production"
						? {}
						: { token: result.token }),
				};
			},
		);
}

export { readBearer, readCookie };
