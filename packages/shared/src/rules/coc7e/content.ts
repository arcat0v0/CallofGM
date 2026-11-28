import { z } from "zod";

/**
 * 本规则的内容包条目 schema（按条目 type 索引）。P1 只提供通用的「资料」条目，
 * 职业、法术、怪物等具体类型随对应规则的内容包期次补充。
 */
export const ReferenceEntryData = z.object({
	summary: z.string().max(2000).optional(),
	body: z.string().max(20000).optional(),
	fields: z
		.record(
			z.string().min(1).max(64),
			z.union([z.string().max(500), z.number(), z.boolean()]),
		)
		.optional(),
});
export type ReferenceEntryData = z.infer<typeof ReferenceEntryData>;

export const contentEntrySchemas = {
	reference: ReferenceEntryData,
} as const satisfies Record<string, z.ZodType>;

export const contentTranslatablePaths = {
	reference: ["summary", "body", "fields.*"],
} as const;
