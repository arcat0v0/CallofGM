import type {
	ContentAttributionDto,
	ContentAttributionsResponse,
	ContentEntryDto,
	ContentEntryListResponse,
	ContentPackDto,
	ContentPackInstallResponse,
	ContentPackListResponse,
} from "@cogm/shared";
import { api } from "@/lib/api";

export async function listContentPacks(): Promise<ContentPackListResponse> {
	return api<ContentPackListResponse>("/admin/content-packs");
}

export async function installBundledContentPack(id: string): Promise<ContentPackInstallResponse> {
	return api<ContentPackInstallResponse>(`/admin/content-packs/bundled/${encodeURIComponent(id)}`, { method: "POST" });
}

export async function uploadContentPack(
	files: readonly File[],
): Promise<ContentPackInstallResponse> {
	const body = new FormData();
	if (files.length === 1 && files[0]) body.set("file", files[0], files[0].name);
	else for (const file of files) body.append("files", file, file.name);
	return api<ContentPackInstallResponse>("/admin/content-packs", {
		method: "POST",
		body,
	});
}

export async function installRemoteContentPack(id: string): Promise<ContentPackInstallResponse> {
	return api<ContentPackInstallResponse>(`/admin/content-importers/${encodeURIComponent(id)}/install`, { method: "POST" });
}

export async function setContentPackEnabled(
	id: string,
	enabled: boolean,
	priority?: number,
): Promise<ContentPackDto> {
	return api<ContentPackDto>(`/admin/content-packs/${encodeURIComponent(id)}`, {
		method: "PATCH",
		body: JSON.stringify({ enabled, priority }),
	});
}

export async function deleteContentPack(id: string): Promise<void> {
	await api(`/admin/content-packs/${encodeURIComponent(id)}`, {
		method: "DELETE",
	});
}

export async function searchContentEntries(input: {
	ruleId: string;
	type?: string | undefined;
	q?: string | undefined;
	lang?: string | undefined;
	original?: boolean | undefined;
	cursor?: string | null | undefined;
	limit?: number | undefined;
}): Promise<ContentEntryListResponse> {
	const params = new URLSearchParams({ ruleId: input.ruleId });
	if (input.type) params.set("type", input.type);
	if (input.q?.trim()) params.set("q", input.q.trim());
	if (input.lang) params.set("lang", input.lang);
	if (input.original) params.set("original", "true");
	if (input.cursor) params.set("cursor", input.cursor);
	if (input.limit) params.set("limit", String(input.limit));
	return api<ContentEntryListResponse>(`/content/entries?${params}`);
}

export async function fetchContentEntry(
	packId: string,
	entryId: string,
	lang?: string,
): Promise<ContentEntryDto> {
	const query = lang ? `?lang=${encodeURIComponent(lang)}` : "";
	return api<ContentEntryDto>(
		`/content/entries/${encodeURIComponent(packId)}/${encodeURIComponent(entryId)}${query}`,
	);
}

export async function fetchContentAttributions(): Promise<
	ContentAttributionDto[]
> {
	return (await api<ContentAttributionsResponse>("/content/attributions"))
		.items;
}
