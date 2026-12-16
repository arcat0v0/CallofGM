import { Database } from "bun:sqlite";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { TemplateDetailDto, TrackDto } from "@cogm/shared";
import { drizzle } from "drizzle-orm/bun-sqlite";
import sharp from "sharp";
import { runMigrations } from "@/platform/db/migration";
import * as schema from "@/platform/db/schema";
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
} from "../helpers/setup";

function buildMp3WithPngCover(png: Uint8Array): Uint8Array {
	const enc = new TextEncoder();
	const mime = enc.encode("image/png");
	const payload = new Uint8Array(1 + mime.length + 1 + 1 + 1 + png.length);
	let offset = 0;
	payload[offset++] = 0x00; // ISO-8859-1
	payload.set(mime, offset);
	offset += mime.length;
	payload[offset++] = 0x00;
	payload[offset++] = 0x03; // front cover
	payload[offset++] = 0x00; // empty description
	payload.set(png, offset);

	const frame = new Uint8Array(10 + payload.length);
	frame.set(enc.encode("APIC"), 0);
	new DataView(frame.buffer).setUint32(4, payload.length, false);
	frame.set(payload, 10);

	const tagSize = frame.length;
	const header = new Uint8Array(10);
	header.set(enc.encode("ID3"), 0);
	header[3] = 3; // ID3v2.3
	header[6] = (tagSize >>> 21) & 0x7f;
	header[7] = (tagSize >>> 14) & 0x7f;
	header[8] = (tagSize >>> 7) & 0x7f;
	header[9] = tagSize & 0x7f;

	const mp3Frame = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00]);
	const result = new Uint8Array(header.length + frame.length + mp3Frame.length);
	result.set(header, 0);
	result.set(frame, header.length);
	result.set(mp3Frame, header.length + frame.length);
	return result;
}

describe("local audio cover extraction & template propagation", () => {
	let ctx: TestContext;
	let server: TestServer;

	function api(path: string, init: RequestInit & { token?: string } = {}) {
		const { token, ...requestInit } = init;
		return ctx.app.handle(
			new Request(`http://localhost${path}`, {
				...requestInit,
				headers: {
					...(requestInit.body && !(requestInit.body instanceof FormData)
						? { "content-type": "application/json" }
						: {}),
					...(token ? { authorization: `Bearer ${token}` } : {}),
					...requestInit.headers,
				},
			}),
		);
	}

	async function uploadAudio(bytes: Uint8Array, filename: string): Promise<string> {
		const form = new FormData();
		form.append("file", new File([bytes], filename, { type: "audio/mpeg" }));
		form.append("purpose", "audio");
		const res = await api("/api/v1/media/upload", {
			method: "POST",
			token: ctx.gmToken,
			body: form,
		});
		expect(res.status).toBe(200);
		const body = (await res.json()) as { id: string };
		return body.id;
	}

	beforeAll(async () => {
		ctx = await setupTestApp({
			players: ["listener", "outsider"],
			claims: [{ player: "listener", role: "ob" }],
		});
		server = listenTestApp(ctx.app);
	});

	afterAll(async () => {
		await stopServer(server);
		ctx.container.dbContext.sqlite.close();
	});

	test("extracts embedded cover on upload track creation, serves to session members, and broadcasts via BgmState", async () => {
		const pngBuf = await sharp({
			create: {
				width: 64,
				height: 64,
				channels: 3,
				background: { r: 20, g: 140, b: 220 },
			},
		})
			.png()
			.toBuffer();
		const mp3WithCover = buildMp3WithPngCover(
			new Uint8Array(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength),
		);
		const audioAssetId = await uploadAudio(mp3WithCover, "with-cover.mp3");

		const createRes = await api(`/api/v1/gm/modules/${ctx.moduleId}/tracks`, {
			method: "POST",
			token: ctx.gmToken,
			body: JSON.stringify({
				source: "upload",
				name: "Covered Theme",
				audioAssetId,
				type: "bgm",
				duration: 90_000,
			}),
		});
		expect(createRes.status).toBe(200);
		const track = TrackDto.parse(await createRes.json());
		expect(track.coverAssetId).toBeTruthy();
		expect(track.coverUrl).toBeNull();

		// GM and active session participant can read the extracted cover asset; outsider cannot
		const gmCover = await api(`/api/v1/media/${track.coverAssetId}`, {
			token: ctx.gmToken,
		});
		expect(gmCover.status).toBe(200);
		expect(gmCover.headers.get("content-type")).toBe("image/webp");

		const listenerCover = await api(`/api/v1/media/${track.coverAssetId}`, {
			token: ctx.playerTokens.get("listener"),
		});
		expect(listenerCover.status).toBe(200);

		const outsiderCover = await api(`/api/v1/media/${track.coverAssetId}`, {
			token: ctx.playerTokens.get("outsider"),
		});
		expect(outsiderCover.status).toBe(403);

		// Broadcast via audio:bgm and verify reconnect snapshot
		await setSessionPhase(ctx, "free_discussion");
		const wsUrl = `ws://127.0.0.1:${server.server.port}/api/v1/sessions/${ctx.sessionId}/ws`;
		const gm = await connectWs(wsUrl, ctx.gmToken);
		await gm.waitFor((m) => m.type === "snapshot");
		const listener = await connectWs(wsUrl, ctx.playerTokens.get("listener")!);
		await listener.waitFor((m) => m.type === "snapshot");

		sendCommand(
			gm,
			"audio:bgm",
			{ action: "play", trackId: track.id, expectedVersion: 0 },
			"local-cover-play",
		);
		const playing = await listener.waitFor((m) => m.type === "audio:bgm");
		expect(playing.payload.bgm).toMatchObject({
			trackId: track.id,
			source: "upload",
			audioAssetId,
			coverAssetId: track.coverAssetId,
			coverUrl: null,
		});

		await closeWs(listener);
		const reconnected = await connectWs(wsUrl, ctx.playerTokens.get("listener")!);
		const snap = await reconnected.waitFor((m) => m.type === "snapshot");
		expect(snap.payload.bgm).toMatchObject({
			trackId: track.id,
			coverAssetId: track.coverAssetId,
			coverUrl: null,
		});
		await Promise.all([closeWs(gm), closeWs(reconnected)]);

		// Template round-trip preserves coverAssetId
		const tplRes = await api("/api/v1/gm/templates", {
			method: "POST",
			token: ctx.gmToken,
			body: JSON.stringify({
				name: "Cover Template",
				description: "test",
				ruleId: "coc7e",
				sourceModuleId: ctx.moduleId,
			}),
		});
		expect(tplRes.status).toBe(200);
		const tpl = (await tplRes.json()) as { id: string };

		const detailRes = await api(`/api/v1/gm/templates/${tpl.id}`, {
			token: ctx.gmToken,
		});
		expect(detailRes.status).toBe(200);
		const detail = TemplateDetailDto.parse(await detailRes.json());
		expect(detail.tracks[0]?.coverAssetId).toBe(track.coverAssetId);

		const instRes = await api(`/api/v1/gm/templates/${tpl.id}/instantiate`, {
			method: "POST",
			token: ctx.gmToken,
			body: JSON.stringify({ name: "Instantiated Module" }),
		});
		expect(instRes.status).toBe(200);
		const inst = (await instRes.json()) as { moduleId: string };
		const instTracks = await ctx.container.catalogRepo.listTracksByModuleId(
			inst.moduleId,
			{ limit: 10 },
		);
		expect(instTracks.items[0]?.coverAssetId).toBe(track.coverAssetId);
	});

	test("falls back gracefully when uploaded audio has no cover, and clears cover when audioAssetId is replaced", async () => {
		const plainMp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0x00, 0x00, 0x00, 0x00]);
		const plainAssetId = await uploadAudio(plainMp3, "no-cover.mp3");

		const createRes = await api(`/api/v1/gm/modules/${ctx.moduleId}/tracks`, {
			method: "POST",
			token: ctx.gmToken,
			body: JSON.stringify({
				source: "upload",
				name: "Plain Theme",
				audioAssetId: plainAssetId,
				type: "bgm",
				duration: 30_000,
			}),
		});
		expect(createRes.status).toBe(200);
		const track = TrackDto.parse(await createRes.json());
		expect(track.coverAssetId).toBeNull();
		expect(track.coverUrl).toBeNull();

		// Replace audioAssetId with one that has a cover -> extracts coverAssetId
		const pngBuf = await sharp({
			create: {
				width: 32,
				height: 32,
				channels: 3,
				background: { r: 200, g: 80, b: 40 },
			},
		})
			.png()
			.toBuffer();
		const coveredAssetId = await uploadAudio(
			buildMp3WithPngCover(
				new Uint8Array(pngBuf.buffer, pngBuf.byteOffset, pngBuf.byteLength),
			),
			"replacement.mp3",
		);
		const patchRes = await api(`/api/v1/gm/modules/tracks/${track.id}`, {
			method: "PATCH",
			token: ctx.gmToken,
			body: JSON.stringify({ audioAssetId: coveredAssetId }),
		});
		expect(patchRes.status).toBe(200);
		const updated = TrackDto.parse(await patchRes.json());
		expect(updated.coverAssetId).toBeTruthy();

		// Replace back with plain MP3 -> clears coverAssetId
		const clearRes = await api(`/api/v1/gm/modules/tracks/${track.id}`, {
			method: "PATCH",
			token: ctx.gmToken,
			body: JSON.stringify({ audioAssetId: plainAssetId }),
		});
		expect(clearRes.status).toBe(200);
		expect(TrackDto.parse(await clearRes.json()).coverAssetId).toBeNull();
	});

	test("migration 0025 applies cleanly on both fresh and existing SQLite databases", async () => {
		// Fresh DB via runMigrations
		const freshSqlite = new Database(":memory:");
		const freshDb = drizzle(freshSqlite, { schema });
		await runMigrations(freshDb);
		const trackCols = freshSqlite
			.query("PRAGMA table_info(tracks)")
			.all() as Array<{ name: string }>;
		expect(trackCols.map((c) => c.name)).toEqual(
			expect.arrayContaining(["cover_asset_id", "cover_url"]),
		);
		const templateTrackCols = freshSqlite
			.query("PRAGMA table_info(template_tracks)")
			.all() as Array<{ name: string }>;
		expect(templateTrackCols.map((c) => c.name)).toEqual(
			expect.arrayContaining(["cover_asset_id", "cover_url"]),
		);
		freshSqlite.close();

		// Existing pre-0025 DB with rows in tracks and template_tracks
		const existingSqlite = new Database(":memory:");
		const migrationsDir = new URL("../../migrations/", import.meta.url);
		for (const name of [
			"0000_initial_multi_ruleset.sql",
			"0005_lazy_xorn.sql",
		]) {
			existingSqlite.exec(await Bun.file(new URL(name, migrationsDir)).text());
		}
		existingSqlite.exec("PRAGMA foreign_keys=OFF");
		existingSqlite
			.query(
				"INSERT INTO tracks (id, module_id, name, source, audio_asset_id, type, duration, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
			)
			.run("t-old", "m1", "Old Track", "upload", "a1", "bgm", 1000, 1);
		existingSqlite
			.query(
				"INSERT INTO template_tracks (id, template_id, name, source, audio_asset_id, type, duration, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
			)
			.run("tt-old", "tpl1", "Old Template Track", "upload", "a1", "se", 500, 1);

		existingSqlite.exec(
			await Bun.file(
				new URL("0025_track_cover_art.sql", migrationsDir),
			).text(),
		);
		expect(
			existingSqlite.query("SELECT * FROM tracks WHERE id = ?").get("t-old"),
		).toMatchObject({
			id: "t-old",
			cover_asset_id: null,
			cover_url: null,
		});
		expect(
			existingSqlite
				.query("SELECT * FROM template_tracks WHERE id = ?")
				.get("tt-old"),
		).toMatchObject({
			id: "tt-old",
			cover_asset_id: null,
			cover_url: null,
		});
		existingSqlite.close();
	});
});
