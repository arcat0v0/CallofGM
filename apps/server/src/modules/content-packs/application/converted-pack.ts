import type { ContentEntryFailure } from "@cogm/shared";

export interface ContentImportFile {
	name: string;
	data: Uint8Array;
}

/** 导入器输出：清单与条目尚未校验（由安装用例统一校验），资源按 assets/ 相对路径给出 */
export interface ConvertedContentPack {
	manifest: unknown;
	entries: Array<{ value: unknown; source: string }>;
	assets: Map<string, Uint8Array>;
	/** 解析阶段已发现的失败（如非法 JSON 行），并入安装失败报告 */
	failures: ContentEntryFailure[];
	/** 转换后的有效条目统计，解析失败详见 failures。 */
	coverage?: {
		countsByType: Record<string, number>;
		failures: ContentEntryFailure[];
		skipped: number;
	};
	warnings?: string[];
	digest: string;
}
