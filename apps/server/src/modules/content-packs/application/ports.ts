import type { ContentPackManifest } from "@cogm/shared";

export interface ContentPackRow {
	id: string;
	ruleId: string;
	manifest: ContentPackManifest;
	digest: string;
	enabled: boolean;
	installedBy: string | null;
	installedAt: number;
	entryCount: number;
}

export interface ContentEntryRow {
	packId: string;
	entryId: string;
	type: string;
	name: string;
	nameAlt: string | null;
	tags: string[];
	data: unknown;
	/** 包内 assets/ 相对路径，无图为 null */
	imgAssetKey: string | null;
}

export interface ContentEntryQuery {
	ruleId: string;
	type?: string | undefined;
	q?: string | undefined;
	limit: number;
	/** 键集游标：上一页最后一条的 [name, packId, entryId] */
	after?: readonly [string, string, string] | undefined;
}

export interface ContentPackRepository {
	listPacks(): Promise<ContentPackRow[]>;
	findPack(id: string): Promise<ContentPackRow | null>;
	/** 原子地写入（或替换同 id 的旧版本）一个包及其全部条目与检索索引 */
	savePack(
		pack: Omit<ContentPackRow, "entryCount">,
		entries: ContentEntryRow[],
	): Promise<void>;
	setEnabled(id: string, enabled: boolean, priority?: number): Promise<boolean>;
	deletePack(id: string): Promise<boolean>;
	/** 在已启用的内容包中检索（kind=content）；q 为空时按类型列出 */
	searchEntries(query: ContentEntryQuery): Promise<ContentEntryRow[]>;
	listPackEntries(packId: string): Promise<ContentEntryRow[]>;
	findEntry(packId: string, entryId: string): Promise<ContentEntryRow | null>;
	/** 已启用的语言覆盖包中对应底包条目的覆盖行 */
	findOverlayEntries(
		basePackIds: readonly string[],
		language: string,
		keys: ReadonlyArray<{ type: string; entryId: string }>,
	): Promise<
		Array<{
			overlay: Pick<ContentPackRow, "id" | "manifest" | "installedAt">;
			basePackId: string;
			entry: ContentEntryRow;
		}>
	>;
}

export interface ContentAssetStore {
	/** 原子地用新资源集替换某个包的 assets/ 目录 */
	replacePackAssets(
		packId: string,
		files: ReadonlyMap<string, Uint8Array>,
	): Promise<void>;
	removePackAssets(packId: string): Promise<void>;
	/** 解析 assets/ 下的文件绝对路径；非法或不存在返回 null */
	resolveAsset(packId: string, relativePath: string): Promise<string | null>;
}
