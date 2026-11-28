import { createHash } from "node:crypto";
import { join } from "node:path";
import {
	ContentPackManifest,
	type ContentPackManifest as Manifest,
} from "@cogm/shared";
import type { ConvertedContentPack } from "../application/converted-pack";

export async function readBundledContentManifest(
	directory: string,
): Promise<Manifest> {
	const file = Bun.file(join(directory, "manifest.json"));
	return ContentPackManifest.parse(await file.json());
}

/** The directory comes from bootstrap. Never resolve a user-supplied path. */
export async function readBundledContentPack(
	directory: string,
): Promise<ConvertedContentPack> {
	const manifest = await readBundledContentManifest(directory);
	const hash = createHash("sha256").update(JSON.stringify(manifest));
	const entries: ConvertedContentPack["entries"] = [];
	for (const type of manifest.entryTypes) {
		const name = "entries/" + type + ".jsonl";
		const jsonl = await Bun.file(join(directory, name)).text();
		hash.update(name).update(jsonl);
		for (const [index, line] of jsonl.split("\n").entries()) {
			if (line.trim())
				entries.push({
					value: JSON.parse(line),
					source: name + ":" + (index + 1),
				});
		}
	}
	return {
		manifest,
		entries,
		failures: [],
		assets: new Map(),
		digest: "sha256:" + hash.digest("hex"),
	};
}
