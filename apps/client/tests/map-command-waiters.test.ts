import { describe, expect, test } from "bun:test";
import {
	failPendingMapCommands,
	hasPendingMapCommands,
	settleMapCommand,
	waitForMapCommand,
	waitForMapCommandsIdle,
} from "../src/stores/play/slices/map-slice";

describe("map command waiters and session refresh", () => {
	test("idle resolves immediately when nothing is pending", async () => {
		expect(hasPendingMapCommands()).toBe(false);
		const started = Date.now();
		await waitForMapCommandsIdle(1000);
		expect(Date.now() - started).toBeLessThan(100);
	});

	test("idle waits until the reply settles the command", async () => {
		const pending = waitForMapCommand("cmd-1");
		expect(hasPendingMapCommands()).toBe(true);
		const idle = waitForMapCommandsIdle(1000);
		setTimeout(
			() => settleMapCommand("cmd-1", { ok: true, payload: { ids: ["t"] } }),
			40,
		);
		await idle;
		expect(hasPendingMapCommands()).toBe(false);
		expect(await pending).toEqual({ ids: ["t"] });
	});

	test("idle gives up after the grace period without failing the command", async () => {
		const pending = waitForMapCommand("cmd-2");
		await waitForMapCommandsIdle(60);
		expect(hasPendingMapCommands()).toBe(true);
		failPendingMapCommands("Session reset");
		await expect(pending).rejects.toThrow("Session reset");
	});
});
