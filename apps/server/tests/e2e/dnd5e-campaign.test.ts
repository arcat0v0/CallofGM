import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CharacterDto,
	CreateSessionResponse,
	defaultMapConfig,
	dnd5e,
	SessionSnapshotPayload,
} from "@cogm/shared";
import {
	closeWs,
	connectWs,
	listenTestApp,
	ScriptedRandomSource,
	sendCommand,
	setupTestApp,
	stopServer,
	type TestWebSocket,
} from "../helpers/setup";

test("a 2014 session resolves edition-specific checks and common dice commands over WS", async () => {
	const dir = await mkdtemp(join(tmpdir(), "cogm-dnd5e-"));
	const { app, container, gmToken } = await setupTestApp({
		themesDir: join(dir, "themes"),
		contentPacksDir: join(dir, "packs"),
		randomSource: new ScriptedRandomSource([4, 3, 18, 7]),
	});
	const server = listenTestApp(app);
	const origin = `127.0.0.1:${server.server.port}`;
	let socket: TestWebSocket | undefined;
	async function post(path: string, body: unknown, method = "POST") {
		const response = await fetch(`http://${origin}/api/v1${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${gmToken}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify(body),
		});
		const result = await response.json();
		expect({ path, status: response.status, result }).toMatchObject({
			status: 200,
		});
		return result;
	}
	async function command(
		connection: TestWebSocket,
		type: string,
		payload: unknown,
	) {
		const commandId = crypto.randomUUID();
		sendCommand(connection, type, payload, commandId);
		const reply = await connection.waitFor(
			(event) => event.commandId === commandId,
		);
		expect(reply).toMatchObject({ type: "command:accepted" });
		return reply.payload;
	}
	try {
		const { id: characterId } = CharacterDto.parse(
			await post("/gm/characters", {
				name: "Scout",
				kind: "npc",
				ruleId: "dnd5e",
				sheetData: { ...dnd5e.createBlankSheet(), raceId: "high-elf" },
			}),
		);
		const { id: moduleId } = (await post("/gm/modules", {
			name: "The Crossing",
			description: "A crossing used for the 2014 mechanics test.",
			ruleId: "dnd5e",
		})) as { id: string };
		const { id: customSightId } = CharacterDto.parse(
			await post("/gm/characters", {
				name: "Lookout",
				kind: "npc",
				ruleId: "dnd5e",
				sheetData: { ...dnd5e.createBlankSheet(), raceId: "high-elf" },
			}),
		);
		await post(`/gm/modules/${moduleId}/characters`, { characterId });
		await post(
			`/gm/characters/${customSightId}`,
			{
				prototypeToken: {
					sight: { enabled: true, range: 25, visionMode: "basic" },
				},
			},
			"PATCH",
		);
		await post(`/gm/modules/${moduleId}/characters`, {
			characterId: customSightId,
		});
		const { id: moduleSceneId } = (await post(
			`/gm/modules/${moduleId}/scenes`,
			{
				name: "Bridge",
				sortOrder: 0,
				kind: "map",
				map: defaultMapConfig(),
			},
		)) as { id: string };
		await post(`/gm/scenes/${moduleSceneId}/docs/tokens`, {
			docs: [{ characterId, x: 400, y: 100 }],
		});
		const { session } = CreateSessionResponse.parse(
			await post("/gm/sessions", {
				moduleId,
				characterIds: [characterId, customSightId],
			}),
		);
		const gmPath = `/gm/sessions/${session.id}`;
		await post(`${gmPath}/status`, { status: "preparing" });
		await post(`${gmPath}/status`, { status: "active" });
		socket = await connectWs(
			`ws://${origin}/api/v1/sessions/${session.id}/ws`,
			gmToken,
		);
		const initial = SessionSnapshotPayload.parse(
			(await socket.waitFor((event) => event.type === "snapshot")).payload,
		);
		expect(initial.session.ruleId).toBe("dnd5e");
		const { sessionSceneId: sceneId } = await command(socket, "scene:switch", {
			sceneId: moduleSceneId,
		});
		const tokens = await command(socket, "scene-doc:create", {
			sceneId,
			collection: "tokens",
			docs: [
				{ characterId, x: 100, y: 100 },
				{ characterId, x: 200, y: 100, sight: { enabled: false } },
				{ spawn: { characterId }, x: 300, y: 100 },
				{ characterId: customSightId, x: 500, y: 100 },
			],
		});
		expect(tokens.ids).toHaveLength(4);
		const created = await container
			.mapsRepoFactory(container.db)
			.listDocs({ kind: "session", id: sceneId }, "tokens");
		const byX = new Map(created.map(({ data }) => [data.x, data.sight]));
		expect(byX.get(100)).toMatchObject({
			enabled: true,
			range: 60,
			visionMode: "darkvision",
		});
		expect(byX.get(200)).toMatchObject({
			enabled: false,
			range: 0,
			visionMode: "basic",
		});
		expect(byX.get(300)).toMatchObject({
			enabled: true,
			range: 60,
			visionMode: "darkvision",
		});
		expect(byX.get(400)).toMatchObject({
			enabled: true,
			range: 60,
			visionMode: "darkvision",
		});
		expect(byX.get(500)).toMatchObject({
			enabled: true,
			range: 25,
			visionMode: "basic",
		});

		expect(
			await command(socket, "dice:roll", { expression: "2d6+3" }),
		).toMatchObject({ rolled: true, total: 10 });
		await command(socket, "rule:action", {
			action: "condition",
			characterId,
			input: { condition: "exhaustion", active: true, level: 1 },
		});
		await command(socket, "check:perform", {
			characterId,
			skillKey: "ability:dex",
			options: { dc: 10 },
		});
		const check = await socket.waitFor(
			(event) => event.type === "check:resolved",
		);
		expect(check.payload).toMatchObject({
			characterId,
			result: {
				ruleId: "dnd5e",
				mode: "disadvantage",
				modifier: 2,
				rolls: [18, 7],
				total: 9,
				success: false,
			},
		});
	} finally {
		if (socket) await closeWs(socket);
		await stopServer(server);
		container.dbContext.sqlite.close();
		await rm(dir, { recursive: true, force: true });
	}
});
