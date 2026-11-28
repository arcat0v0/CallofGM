import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "crypto";
import { Elysia } from "elysia";
import { Container } from "@/bootstrap/container";
import { createIdentityRoutes } from "@/modules/identity/transport/routes";
import { blacklistEntries } from "@/platform/db/schema";
import { AppError } from "@/platform/errors/app-error";
import { seedAccounts, testAppConfig } from "../helpers/setup";

describe("Identity and Auth contract tests", () => {
	let container: Container;
	let app: any;
	const gmPassword = "test-gm-password";

	beforeAll(async () => {
		container = new Container([], { config: testAppConfig() });
		await container.startupService.startup();
		await seedAccounts(container.db, gmPassword);

		app = new Elysia()
			.onError(({ error, code, set }) => {
				if (error instanceof AppError) {
					set.status = error.statusCode;
					return {
						code: error.code,
						message: error.message,
						metadata: error.metadata,
					};
				}
				if (code === "VALIDATION") {
					set.status = 400;
					return {
						code: "VALIDATION_FAILED",
						message: error.message,
					};
				}
				set.status = 500;
				return {
					code: "INTERNAL_SERVER_ERROR",
					message: (error as Error).message,
				};
			})
			.use(createIdentityRoutes(container));
	});

	afterAll(() => {
		container.dbContext.sqlite.close();
	});

	test("GM Login - Success", async () => {
		const response = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: gmPassword }),
			}),
		);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.sessionToken).toBeDefined();
		expect(body.expiresAt).toBeDefined();

		const cookie = response.headers.get("Set-Cookie");
		expect(cookie).toContain("gm_session=");
	});

	test("用户可设置和清除自己的显示名，登录名保持有效", async () => {
		const login = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: gmPassword }),
			}),
		);
		const { sessionToken } = await login.json();
		const headers = {
			"Content-Type": "application/json",
			Authorization: `Bearer ${sessionToken}`,
		};
		const update = (displayName: unknown) =>
			app.handle(
				new Request("http://localhost/api/v1/auth/profile", {
					method: "PUT",
					headers,
					body: JSON.stringify({ displayName }),
				}),
			);
		const me = () =>
			app.handle(new Request("http://localhost/api/v1/auth/me", { headers }));
		expect((await update("第一行\n第二行")).status).toBe(400);
		expect((await update("  桌边主持人  ")).status).toBe(200);
		expect(await (await me()).json()).toMatchObject({
			username: "gm",
			displayName: "桌边主持人",
		});
		expect((await update(null)).status).toBe(200);
		expect(await (await me()).json()).toMatchObject({
			username: "gm",
			displayName: null,
		});
	});

	test("GM Login - Wrong Password", async () => {
		const response = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: "wrong-password" }),
			}),
		);
		expect(response.status).toBe(401);
		const body = await response.json();
		expect(body.code).toBe("INVALID_CREDENTIALS");
	});

	test("GM Login - Validation Failure", async () => {
		const response = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "", password: "" }),
			}),
		);
		expect(response.status).toBe(400);
		const body = await response.json();
		expect(body.code).toBe("VALIDATION_FAILED");
	});

	test("GM Logout - Revoke Session", async () => {
		const loginRes = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: gmPassword }),
			}),
		);
		const { sessionToken } = await loginRes.json();

		const logoutRes = await app.handle(
			new Request("http://localhost/api/v1/auth/logout", {
				method: "POST",
				headers: {
					Authorization: `Bearer ${sessionToken}`,
				},
			}),
		);
		expect(logoutRes.status).toBe(200);
		const logoutBody = await logoutRes.json();
		expect(logoutBody.success).toBe(true);

		const logoutRes2 = await app.handle(
			new Request("http://localhost/api/v1/auth/logout", {
				method: "POST",
				headers: {
					Authorization: `Bearer ${sessionToken}`,
				},
			}),
		);
		expect(logoutRes2.status).toBe(401);
		const logoutBody2 = await logoutRes2.json();
		expect(logoutBody2.code).toBe("AUTH_REQUIRED");
	});

	test("Player Identity - Create and Recover", async () => {
		const fingerprint = "fingerprint-xyz";
		const response = await app.handle(
			new Request("http://localhost/api/v1/player/identity", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ fingerprint }),
			}),
		);
		expect(response.status).toBe(200);
		const body = await response.json();
		expect(body.playerId).toBeDefined();
		expect(body.token).toBeDefined();

		const playerId = body.playerId;
		const token = body.token;

		const response2 = await app.handle(
			new Request("http://localhost/api/v1/player/identity", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ fingerprint }),
			}),
		);
		expect(response2.status).toBe(200);
		const body2 = await response2.json();
		expect(body2.playerId).toBe(playerId);

		const response3 = await app.handle(
			new Request("http://localhost/api/v1/player/identity", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ fingerprint, token }),
			}),
		);
		expect(response3.status).toBe(200);
		const body3 = await response3.json();
		expect(body3.playerId).toBe(playerId);
	});

	test("Player Identity - Blacklist Rejection", async () => {
		const blacklistedFingerprint = "banned-device";
		const bHash = createHash("sha256")
			.update(blacklistedFingerprint)
			.digest("hex");

		await container.db.insert(blacklistEntries).values({
			id: "ban-1",
			fingerprintHash: bHash,
			reason: "Malicious activity",
			expiresAt: Date.now() + 24 * 60 * 60 * 1000,
			createdAt: Date.now(),
		});

		const response = await app.handle(
			new Request("http://localhost/api/v1/player/identity", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Fingerprint": blacklistedFingerprint,
				},
				body: JSON.stringify({ fingerprint: blacklistedFingerprint }),
			}),
		);
		expect(response.status).toBe(403);
		const body = await response.json();
		expect(body.code).toBe("BLACKLISTED_FINGERPRINT");
	});

	test("Player Me - resolves the player from the cookie without a fingerprint", async () => {
		const identity = await app.handle(
			new Request("http://localhost/api/v1/player/identity", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ fingerprint: "me-cookie-fp" }),
			}),
		);
		expect(identity.status).toBe(200);
		const identityBody = await identity.json();
		const setCookie = identity.headers.get("set-cookie") ?? "";
		expect(setCookie).toContain("player_token=");
		const cookie = setCookie.split(";")[0] ?? "";

		const me = await app.handle(
			new Request("http://localhost/api/v1/player/me", {
				headers: { Cookie: cookie },
			}),
		);
		expect(me.status).toBe(200);
		const meBody = (await me.json()) as { playerId: string };
		expect(meBody.playerId).toBe(identityBody.playerId);
	});

	test("Player Me - rejects requests without a valid player cookie", async () => {
		const anonymous = await app.handle(
			new Request("http://localhost/api/v1/player/me"),
		);
		expect(anonymous.status).toBe(401);
		expect((await anonymous.json()).code).toBe("AUTH_REQUIRED");

		const forged = await app.handle(
			new Request("http://localhost/api/v1/player/me", {
				headers: { Cookie: "player_token=forged-token-value" },
			}),
		);
		expect(forged.status).toBe(401);
		expect((await forged.json()).code).toBe("AUTH_REQUIRED");
	});

	test("Player Me - a GM session cookie does not resolve a player", async () => {
		const login = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: gmPassword }),
			}),
		);
		const { sessionToken } = await login.json();
		const me = await app.handle(
			new Request("http://localhost/api/v1/player/me", {
				headers: { Cookie: `gm_session=${sessionToken}` },
			}),
		);
		expect(me.status).toBe(401);
	});

	test("clientIp prefers forwarded header only when trustProxy is true", async () => {
		const { clientIp } = await import("@/platform/security/request-ip");
		const req = new Request("http://localhost", {
			headers: { "x-forwarded-for": "203.0.113.195, 10.0.0.1" },
		});
		const fakeServer = {
			requestIP: () => ({ address: "172.18.0.2" }),
		};

		expect(clientIp(req, fakeServer, true)).toBe("203.0.113.195");
		expect(clientIp(req, fakeServer, false)).toBe("172.18.0.2");
	});

	test("Login leaves short passwords as INVALID_CREDENTIALS rather than INVALID_PASSWORD", async () => {
		const response = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: "short" }),
			}),
		);
		expect(response.status).toBe(401);
		const body = (await response.json()) as { code: string };
		expect(body.code).toBe("INVALID_CREDENTIALS");
	});

	test("Change Password returns 400 INVALID_PASSWORD without Zod internals for PasswordSchema failures", async () => {
		const loginRes = await app.handle(
			new Request("http://localhost/api/v1/auth/login", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: "gm", password: gmPassword }),
			}),
		);
		const { sessionToken } = (await loginRes.json()) as {
			sessionToken: string;
		};

		for (const badNewPassword of ["short7", "p".repeat(129)]) {
			const res = await app.handle(
				new Request("http://localhost/api/v1/auth/password", {
					method: "PUT",
					headers: {
						"Content-Type": "application/json",
						Authorization: `Bearer ${sessionToken}`,
					},
					body: JSON.stringify({
						currentPassword: gmPassword,
						newPassword: badNewPassword,
					}),
				}),
			);
			expect(res.status).toBe(400);
			const text = await res.text();
			const body = JSON.parse(text) as { code: string };
			expect(body.code).toBe("INVALID_PASSWORD");
			expect(text).not.toContain("too_small");
			expect(text).not.toContain("too_big");
			expect(text).not.toContain("issues");
		}

		const missingCurrent = await app.handle(
			new Request("http://localhost/api/v1/auth/password", {
				method: "PUT",
				headers: {
					"Content-Type": "application/json",
					Authorization: `Bearer ${sessionToken}`,
				},
				body: JSON.stringify({
					currentPassword: "",
					newPassword: "valid-new-password",
				}),
			}),
		);
		expect(missingCurrent.status).toBe(400);
		expect(((await missingCurrent.json()) as { code: string }).code).toBe(
			"VALIDATION_FAILED",
		);
	});
});
