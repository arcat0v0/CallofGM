import { join } from "node:path";

const go = Bun.which("go");
if (!go) throw new Error("Building DiceScript requires Go 1.25 or later.");

const directory = join(import.meta.dir, "../native/dicescript");
const binary = process.platform === "win32" ? "runner.exe" : "runner";
const goBuild = Bun.spawn(
	[go, "build", "-trimpath", "-ldflags=-s -w", "-o", binary, "."],
	{
		cwd: directory,
		env: { ...process.env, CGO_ENABLED: "0" },
		stdout: "inherit",
		stderr: "inherit",
	},
);
process.exit(await goBuild.exited);
