import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CharacterDto,
	CreateSessionResponse,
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
	async function post(path: string, body: unknown) {
		const response = await fetch(`http://${origin}/api/v1${path}`, {
			method: "POST",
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
		await post(`/gm/modules/${moduleId}/characters`, { characterId });
		const { session } = CreateSessionResponse.parse(
			await post("/gm/sessions", { moduleId, characterIds: [characterId] }),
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
