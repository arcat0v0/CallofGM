import { join } from "node:path";
import { DiceScriptValue } from "@cogm/shared";
import { z } from "zod";
import { AppError } from "@/platform/errors/app-error";
import {
	DiceExpressionOutOfRangeError,
	InvalidDiceExpressionError,
} from "@/rules/dice-engine";

const interpreterPath = join(
	import.meta.dir,
	"../../native/dicescript",
	process.platform === "win32" ? "runner.exe" : "runner",
);
const reply = z.union([
	z.object({
		value: DiceScriptValue,
		detail: z.string().default(""),
		scope: z.string(),
	}),
	z.object({ error: z.string(), limited: z.boolean().optional() }),
]);
let running = 0;

export async function assertDiceScriptAvailable(): Promise<void> {
	if (!(await Bun.file(interpreterPath).exists())) {
		throw new Error(
			"DiceScript runner is missing. Run bun run build:dicescript.",
		);
	}
}

export async function evaluateDiceScript(
	script: string,
	scope: string | null,
	samples?: number[],
) {
	if (running >= 4) {
		throw new AppError("DICE_SCRIPT_BUSY", "DiceScript is busy", 503);
	}
	running += 1;
	try {
		const child = Bun.spawn([interpreterPath], {
			stdin: Buffer.from(
				JSON.stringify({ script, scope: scope ?? undefined, samples }),
			),
			stdout: "pipe",
			stderr: "ignore",
			timeout: 1500,
			killSignal: "SIGKILL",
			env: { GOMAXPROCS: "1", GOMEMLIMIT: "48MiB" },
		});
		const [code, output] = await Promise.all([
			child.exited,
			child.stdout.text(),
		]);
		if (child.signalCode === "SIGKILL") {
			throw new DiceExpressionOutOfRangeError("DiceScript 执行超时");
		}
		if (code !== 0) {
			throw new Error("DiceScript runner failed");
		}
		const parsed = reply.parse(JSON.parse(output));
		if ("error" in parsed) {
			if (parsed.limited) throw new DiceExpressionOutOfRangeError(parsed.error);
			throw new InvalidDiceExpressionError(parsed.error);
		}
		return parsed;
	} finally {
		running -= 1;
	}
}
