import { createHash } from "node:crypto";

export function sha256(value: string | Uint8Array): string {
	return createHash("sha256").update(value).digest("hex");
}

export function normalizeSrdText(value: string): string {
	return value.normalize("NFKC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
		.replace(/\s+/g, " ").trim();
}
