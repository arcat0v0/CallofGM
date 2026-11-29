import type { ZodType } from "zod";

function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object";
}

const reservedKeys = new Set(["__proto__", "constructor", "prototype"]);

/** 覆盖文本叶节点，保留底包的数据结构，并返回实际接受的补丁。 */
export function applyOverlayData(
	base: unknown,
	patch: unknown,
	paths: readonly string[],
	schema: ZodType | undefined,
	warn: (path: string) => void = () => {},
): { data: unknown; accepted: Record<string, unknown> } {
	if (!isRecord(patch) || Object.keys(patch).length === 0) {
		return { data: base, accepted: {} };
	}
	const data = structuredClone(base);
	const accepted: Record<string, unknown> = {};
	const declarations = paths.map((path) => path.split("."));

	function visit(
		target: unknown,
		input: unknown,
		output: Record<string, unknown>,
		candidates: string[][],
		prefix: string[],
	): void {
		if (!isRecord(input)) return;
		for (const [key, value] of Object.entries(input)) {
			const path = [...prefix, key];
			const remaining = reservedKeys.has(key)
				? []
				: candidates
					.filter(([segment]) => segment === key ||
						(segment === "*" && isRecord(target) && Object.hasOwn(target, key)))
					.map((segments) => segments.slice(1));
			if (isRecord(target) && remaining.length > 0) {
				const exists = Object.hasOwn(target, key);
				const current = exists ? target[key] : undefined;
				if (isRecord(value) && isRecord(current)) {
					const branch: Record<string, unknown> = {};
					visit(current, value, branch, remaining, path);
					if (Object.keys(branch).length > 0) output[key] = branch;
					continue;
				}
				if (
					typeof value === "string" &&
					remaining.some((segments) => segments.length === 0) &&
					(typeof current === "string" || (!exists && !Array.isArray(target)))
				) {
					target[key] = value;
					if (schema?.safeParse(data).success) {
						output[key] = value;
						continue;
					}
					if (exists) target[key] = current;
					else delete target[key];
				}
			}
			warn(path.join("."));
		}
	}

	visit(data, patch, accepted, declarations, []);
	return { data, accepted };
}
