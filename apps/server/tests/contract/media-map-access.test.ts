import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
	MediaAssetDto,
	MediaAssetMetadata,
	PrototypeToken,
} from "@cogm/shared";
import { and, eq } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	characters,
	scenes,
	sessionClaims,
} from "@/platform/db/schema";
import { makePng } from "../helpers/media-fixtures";
import {
	closeWs,
	connectWs,
	listenTestApp,
	sendCommand,
	setSessionPhase,
	setupTestApp,
	stopServer,
	type TestContext,
	type TestServer,
	type TestWebSocket,
} from "../helpers/setup";

/**
 * 玩家对地图素材的读取权限：只有「当前地图实例」引用、且对玩家可见的素材可读。
 * 隐藏文档、非当前实例、模组模板、已删除文档与局外人一律拒绝（防止经可猜 URL 泄漏 GM 内容）。
 */
describe("Media access for battle-map assets", () => {
	let ctx: TestContext;
	let server: TestServer;
	let gm: TestWebSocket;
	let mediaDir = "";

	const assets: Record<string, string> = {};
	const ids: Record<string, string> = {};
	let instanceA = "";
	let instanceB = "";

	const wsUrl = () =>
		`ws://localhost:${server.server?.port}/api/v1/sessions/${ctx.sessionId}/ws`;

	const mapLayer = (assetId: string, width: number, height: number) => ({
		assetId,
		kind: "image" as const,
		width,
		height,
	});

	async function upload(
		purpose: "map" | "token" | "tile",
		width: number,
		height: number,
	): Promise<string> {
		return uploadBlob(purpose, new Blob([await makePng(width, height)]), "a.png");
	}

	async function uploadBlob(purpose: string, file: Blob, filename: string): Promise<string> {
		ctx.container.httpLimits.reset();
		const form = new FormData();
		form.append("file", file, filename);
		form.append("purpose", purpose);
		const res = await ctx.app.handle(
			new Request("http://localhost/api/v1/media/upload", {
				method: "POST",
				headers: { Authorization: `Bearer ${ctx.gmToken}` },
				body: form,
			}),
		);
		expect(res.status).toBe(200);
		return MediaAssetDto.parse(await res.json()).id;
	}

	function get(token: string | null, path: string): Promise<Response> {
		return ctx.app.handle(
			new Request(`http://localhost/api/v1/media/${path}`, {
				headers: token ? { Authorization: `Bearer ${token}` } : {},
			}),
		);
	}

	async function status(token: string | null, path: string): Promise<number> {
		const res = await get(token, path);
		await res.arrayBuffer();
		return res.status;
	}

	async function command(
		type: string,
		payload: unknown,
	): Promise<{ type: string; payload: Record<string, any> }> {
		const commandId = crypto.randomUUID();
		sendCommand(gm, type, payload, commandId);
		const reply = await gm.waitFor((m) => m.commandId === commandId);
		expect(reply.type).toBe("command:accepted");
		return reply;
	}

	async function createDocs(
		sceneId: string,
		collection: "tokens" | "tiles" | "ambientSounds",
		docs: Record<string, unknown>[],
	): Promise<string[]> {
		const reply = await command("scene-doc:create", {
			sceneId,
			collection,
			docs,
		});
		return reply.payload.ids as string[];
	}

	const member = (name: "pc1" | "ob1") => ctx.playerTokens.get(name)!;

	/** 只有当前地图实例可读的素材：玩家 200，局外人与未登录者拒绝 */
	async function expectReadableByMembers(assetId: string) {
		for (const name of ["pc1", "ob1"] as const) {
			expect(await status(member(name), assetId)).toBe(200);
		}
		await expectOutsidersDenied(assetId);
	}

	async function expectOutsidersDenied(assetId: string) {
		expect(await status(ctx.plTokens.get("outsider")!, assetId)).toBe(403);
		expect(await status(ctx.playerTokens.get("stranger")!, assetId)).toBe(403);
		expect(await status(null, assetId)).toBe(401);
	}

	/** 玩家（含 OB）拿不到，GM 作为所有者仍可读 */
	async function expectHiddenFromMembers(assetId: string) {
		for (const name of ["pc1", "ob1"] as const) {
			expect(await status(member(name), assetId)).toBe(403);
		}
		await expectOutsidersDenied(assetId);
		expect(await status(ctx.gmToken, assetId)).toBe(200);
	}

	beforeAll(async () => {
		mediaDir = await mkdtemp(join(tmpdir(), "cogm-media-map-access-"));
		ctx = await setupTestApp({
			mediaDir,
			players: ["ob1", "stranger"],
			plAccounts: ["outsider"],
			characters: [
				{ id: "char-pc1", name: "调查员一号", kind: "pc" },
				{ id: "char-pc2", name: "调查员二号", kind: "pc" },
				{ id: "char-pc3", name: "调查员三号", kind: "pc" },
			],
			claims: [
				{ player: "pc1", role: "pc", characterId: "char-pc1" },
				{ player: "ob1", role: "ob" },
			],
		});
		server = listenTestApp(ctx.app);
		await setSessionPhase(ctx, "free_discussion");

		// 全部素材由 GM 上传：玩家只能靠「当前地图实例引用」读取
		assets.bg = await upload("map", 4200, 300);
		assets.fg = await upload("map", 300, 300);
		assets.floor = await upload("map", 300, 200);
		assets.tokenVisible = await upload("token", 64, 64);
		assets.tokenHidden = await upload("token", 64, 64);
		assets.tokenDeleted = await upload("token", 64, 64);
		assets.tokenOwn = await upload("token", 64, 64);
		assets.tileVisible = await upload("tile", 64, 64);
		assets.tileHidden = await upload("tile", 64, 64);
		assets.protoShown = await upload("token", 64, 64);
		assets.protoShadowed = await upload("token", 64, 64);
		assets.protoHidden = await upload("token", 64, 64);
		assets.otherBg = await upload("map", 200, 200);
		assets.otherToken = await upload("token", 64, 64);
		assets.otherTile = await upload("tile", 64, 64);
		assets.tplBg = await upload("map", 200, 200);
		assets.tplToken = await upload("token", 64, 64);
		assets.tplTile = await upload("tile", 64, 64);
		assets.unreferenced = await upload("map", 200, 200);

		// 人物原型 token 图（直接写库：原型编辑接口属于人物模块，这里只关心可见性）
		for (const [characterId, img] of [
			["char-pc1", assets.protoShown],
			["char-pc2", assets.protoShadowed],
			["char-pc3", assets.protoHidden],
		] as const) {
			await ctx.container.db
				.update(characters)
				.set({
					prototypeTokenJson: JSON.stringify(PrototypeToken.parse({ img })),
				})
				.where(eq(characters.id, characterId));
		}

		gm = await connectWs(wsUrl(), ctx.gmToken);
		await gm.waitFor((m) => m.type === "snapshot");

		// 当前实例 A：底图 + 前景，带可见/隐藏/已删除的 token 与贴图
		const created = await command("scene-map:create", {
			name: "战场 A",
			activate: true,
			map: {
				background: mapLayer(assets.bg!, 4200, 300),
				foreground: mapLayer(assets.fg!, 300, 300),
				levels: [{ id: "upper", name: "上层", bottom: 10, top: 20, background: mapLayer(assets.floor!, 300, 200) }],
			},
		});
		instanceA = created.payload.sessionSceneId;
		const tokenIds = await createDocs(instanceA, "tokens", [
			{ x: 100, y: 100, name: "可见", img: assets.tokenVisible },
			{ x: 200, y: 100, name: "隐藏", img: assets.tokenHidden, hidden: true },
			{ x: 300, y: 100, name: "将删除", img: assets.tokenDeleted },
			// 关联 PC：没有自带图时回退展示人物原型 token 图
			{ x: 400, y: 100, characterId: "char-pc1" },
			// 关联 PC 自带 token 图时不渲染原型图
			{ x: 500, y: 100, characterId: "char-pc2", img: assets.tokenOwn },
			// 隐藏的关联 PC：原型图同样不能泄漏
			{ x: 600, y: 100, characterId: "char-pc3", hidden: true },
		]);
		ids.tokenHidden = tokenIds[1]!;
		ids.tokenDeleted = tokenIds[2]!;
		const tileIds = await createDocs(instanceA, "tiles", [
			{ x: 0, y: 0, width: 100, height: 100, img: assets.tileVisible },
			{
				x: 100,
				y: 0,
				width: 100,
				height: 100,
				img: assets.tileHidden,
				hidden: true,
			},
		]);
		ids.tileHidden = tileIds[1]!;
		await command("scene-doc:delete", {
			sceneId: instanceA,
			collection: "tokens",
			docs: [{ id: ids.tokenDeleted }],
		});

		// 非当前实例 B：素材只在这里被引用
		const other = await command("scene-map:create", {
			name: "战场 B",
			activate: false,
			map: { background: mapLayer(assets.otherBg!, 200, 200) },
		});
		instanceB = other.payload.sessionSceneId;
		await createDocs(instanceB, "tokens", [
			{ x: 100, y: 100, img: assets.otherToken },
		]);
		await createDocs(instanceB, "tiles", [
			{ x: 0, y: 0, width: 100, height: 100, img: assets.otherTile },
		]);

		// 模组里的地图模板：从未切到过，素材只被模板引用
		const rest = (path: string, body: unknown) =>
			ctx.app.handle(
				new Request(`http://localhost${path}`, {
					method: "POST",
					headers: {
						Authorization: `Bearer ${ctx.gmToken}`,
						"Content-Type": "application/json",
					},
					body: JSON.stringify(body),
				}),
			);
		const template = await rest(`/api/v1/gm/modules/${ctx.moduleId}/scenes`, {
			name: "模板地图",
			sortOrder: 9,
			kind: "map",
			map: { background: mapLayer(assets.tplBg!, 200, 200) },
		});
		expect(template.status).toBe(200);
		const templateId = ((await template.json()) as { id: string }).id;
		expect(
			(
				await rest(`/api/v1/gm/scenes/${templateId}/docs/tokens`, {
					docs: [{ x: 10, y: 10, img: assets.tplToken }],
				})
			).status,
		).toBe(200);
		expect(
			(
				await rest(`/api/v1/gm/scenes/${templateId}/docs/tiles`, {
					docs: [{ x: 0, y: 0, width: 50, height: 50, img: assets.tplTile }],
				})
			).status,
		).toBe(200);
	});

	afterAll(async () => {
		await closeWs(gm);
		await stopServer(server);
		ctx.container.dbContext.sqlite.close();
		await rm(mediaDir, { recursive: true, force: true });
	});

	test("member reads the current map background through original, meta, variant and tiles", async () => {
		const id = assets.bg!;
		for (const name of ["pc1", "ob1"] as const) {
			const token = member(name);
			const original = await get(token, id);
			expect(original.status).toBe(200);
			expect(original.headers.get("content-type")).toBe("image/png");
			await original.arrayBuffer();

			const meta = await get(token, `${id}/meta`);
			expect(meta.status).toBe(200);
			const parsed = MediaAssetMetadata.parse(await meta.json());
			expect(parsed.tiles).toMatchObject({ cols: 2, rows: 1 });

			for (const variant of ["thumb", "preview"]) {
				const res = await get(token, `${id}?variant=${variant}`);
				expect(res.status).toBe(200);
				expect(res.headers.get("content-type")).toBe("image/webp");
				await res.arrayBuffer();
			}
			for (const tile of ["0/0", "1/0"]) {
				const res = await get(token, `${id}/tiles/${tile}`);
				expect(res.status).toBe(200);
				expect(res.headers.get("content-type")).toBe("image/webp");
				await res.arrayBuffer();
			}
			// 授权后仍保持原有语义：越界瓦片是 404 而不是 403
			expect(await status(token, `${id}/tiles/2/0`)).toBe(404);
		}
	});

	test("outsiders are denied the same map background on every route", async () => {
		const id = assets.bg!;
		const paths = [
			id,
			`${id}/meta`,
			`${id}?variant=thumb`,
			`${id}?variant=preview`,
			`${id}/tiles/0/0`,
		];
		for (const path of paths) {
			expect(await status(null, path)).toBe(401);
			expect(await status(ctx.plTokens.get("outsider")!, path)).toBe(403);
			expect(await status(ctx.playerTokens.get("stranger")!, path)).toBe(403);
			expect(await status(ctx.gmToken, path)).toBe(200);
		}
	});

	test("member reads the current map foreground", async () => {
		await expectReadableByMembers(assets.fg!);
		await expectReadableByMembers(assets.floor!);
	});

	test("ambient audio access follows the current map and document visibility", async () => {
		const wav = new Uint8Array(16);
		wav.set(new TextEncoder().encode("RIFF"));
		wav.set(new TextEncoder().encode("WAVEfmt "), 8);
		const assetId = await uploadBlob("audio", new Blob([wav]), "rain.wav");
		const [soundId] = await createDocs(instanceA, "ambientSounds", [
			{ x: 5, y: 5, radius: 10, assetId, hidden: true },
		]);
		await expectHiddenFromMembers(assetId);
		await command("scene-doc:update", {
			sceneId: instanceA, collection: "ambientSounds", docs: [{ id: soundId, hidden: false }],
		});
		await expectReadableByMembers(assetId);
		await command("scene-doc:delete", {
			sceneId: instanceA, collection: "ambientSounds", docs: [{ id: soundId }],
		});
		await createDocs(instanceB, "ambientSounds", [{ x: 5, y: 5, radius: 10, assetId }]);
		await expectHiddenFromMembers(assetId);
	});

	test("member reads a visible token image and a visible tile image", async () => {
		await expectReadableByMembers(assets.tokenVisible!);
		await expectReadableByMembers(assets.tileVisible!);
		for (const name of ["pc1", "ob1"] as const) {
			expect(await status(member(name), `${assets.tokenVisible}/meta`)).toBe(200);
			expect(
				await status(member(name), `${assets.tileVisible}?variant=thumb`),
			).toBe(200);
		}
	});

	test("hidden token and tile images do not grant access", async () => {
		await expectHiddenFromMembers(assets.tokenHidden!);
		await expectHiddenFromMembers(assets.tileHidden!);
		for (const name of ["pc1", "ob1"] as const) {
			expect(await status(member(name), `${assets.tokenHidden}/meta`)).toBe(403);
			expect(
				await status(member(name), `${assets.tileHidden}?variant=preview`),
			).toBe(403);
		}
	});

	test("deleted tokens, unreferenced assets and non-current instances do not grant access", async () => {
		await expectHiddenFromMembers(assets.tokenDeleted!);
		await expectHiddenFromMembers(assets.unreferenced!);
		await expectHiddenFromMembers(assets.otherBg!);
		await expectHiddenFromMembers(assets.otherToken!);
		await expectHiddenFromMembers(assets.otherTile!);
	});

	test("module template assets do not grant access to players", async () => {
		await expectHiddenFromMembers(assets.tplBg!);
		await expectHiddenFromMembers(assets.tplToken!);
		await expectHiddenFromMembers(assets.tplTile!);
	});

	test("a linked token without its own image exposes the character prototype image only while visible", async () => {
		await expectReadableByMembers(assets.protoShown!);
		// 自带 token 图的关联 token 不会渲染原型图
		await expectHiddenFromMembers(assets.protoShadowed!);
		// 隐藏 token 的原型图不外泄
		await expectHiddenFromMembers(assets.protoHidden!);
		// 自带的 token 图仍然可读
		await expectReadableByMembers(assets.tokenOwn!);
	});

	test("revealing a hidden doc grants access and hiding it again revokes it", async () => {
		const reveal = (hidden: boolean) =>
			Promise.all([
				command("scene-doc:update", {
					sceneId: instanceA,
					collection: "tokens",
					docs: [{ id: ids.tokenHidden, hidden }],
				}),
				command("scene-doc:update", {
					sceneId: instanceA,
					collection: "tiles",
					docs: [{ id: ids.tileHidden, hidden }],
				}),
			]);
		await reveal(false);
		await expectReadableByMembers(assets.tokenHidden!);
		await expectReadableByMembers(assets.tileHidden!);
		await reveal(true);
		await expectHiddenFromMembers(assets.tokenHidden!);
		await expectHiddenFromMembers(assets.tileHidden!);
	});

	test("a released claim loses access to the map assets", async () => {
		const db = ctx.container.db;
		const obId = ctx.playerIds.get("ob1")!;
		const where = and(
			eq(sessionClaims.sessionId, ctx.sessionId),
			eq(sessionClaims.playerId, obId),
		);
		expect(await status(member("ob1"), assets.bg!)).toBe(200);
		await db.update(sessionClaims).set({ releasedAt: Date.now() }).where(where);
		try {
			for (const assetId of [assets.bg!, assets.tokenVisible!, assets.tileVisible!]) {
				expect(await status(member("ob1"), assetId)).toBe(403);
			}
			expect(await status(member("pc1"), assets.bg!)).toBe(200);
		} finally {
			await db.update(sessionClaims).set({ releasedAt: null }).where(where);
		}
		expect(await status(member("ob1"), assets.bg!)).toBe(200);
	});

	test("switching the current scene moves access with it", async () => {
		await ensureStageScene();
		await command("scene:switch", { sessionSceneId: instanceB });
		await expectReadableByMembers(assets.otherBg!);
		await expectReadableByMembers(assets.otherToken!);
		await expectReadableByMembers(assets.otherTile!);
		await expectHiddenFromMembers(assets.bg!);
		await expectHiddenFromMembers(assets.floor!);
		await expectHiddenFromMembers(assets.tokenVisible!);
		await expectHiddenFromMembers(assets.tileVisible!);

		// 切到舞台场景后，没有任何地图实例是当前实例
		await command("scene:switch", { sceneId: "scene-stage-map-access" });
		await expectHiddenFromMembers(assets.otherBg!);
		await expectHiddenFromMembers(assets.otherToken!);

		// 回到实例 A，并改底图：旧底图失去授权，新底图获得授权
		await command("scene:switch", { sessionSceneId: instanceA });
		await expectReadableByMembers(assets.bg!);
		await command("scene-map:update", {
			sceneId: instanceA,
			map: { background: mapLayer(assets.otherBg!, 200, 200) },
		});
		await expectReadableByMembers(assets.otherBg!);
		await expectHiddenFromMembers(assets.bg!);
		await expectHiddenFromMembers(assets.fg!);
	});

	async function ensureStageScene() {
		await ctx.container.db
			.insert(scenes)
			.values({
				id: "scene-stage-map-access",
				moduleId: ctx.moduleId,
				name: "舞台",
				sortOrder: 20,
				bgAssetId: null,
				createdAt: Date.now(),
				deletedAt: null,
			})
			.onConflictDoNothing();
	}
});
