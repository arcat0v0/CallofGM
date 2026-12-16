import { z } from "zod";
import { HandoutDto } from "./handouts";
import { MapConfig } from "./map/config";
import { MusicProvider, TrackSource } from "./music";
import { RuleId } from "./rules/rule-id";
import { ThemeId } from "./themes";

export const CreateModuleRequest = z.object({
	name: z.string().min(1),
	description: z.string(),
	ruleId: RuleId,
	themeId: ThemeId.nullable().optional(),
});
export type CreateModuleRequest = z.infer<typeof CreateModuleRequest>;

export const UpdateModuleRequest = z.object({
	name: z.string().min(1).optional(),
	description: z.string().optional(),
	themeId: ThemeId.nullable().optional(),
});
export type UpdateModuleRequest = z.infer<typeof UpdateModuleRequest>;

export const SceneKind = z.enum(["stage", "map"]);
export type SceneKind = z.infer<typeof SceneKind>;

export const CreateSceneRequest = z.object({
	name: z.string().min(1),
	sortOrder: z.number().int(),
	bgAssetId: z.string().nullable().optional(),
	kind: SceneKind.default("stage"),
	/** 地图场景的配置；舞台场景忽略 */
	map: MapConfig.optional(),
});
export type CreateSceneRequest = z.infer<typeof CreateSceneRequest>;

export const UpdateSceneRequest = z.object({
	name: z.string().min(1).optional(),
	sortOrder: z.number().int().optional(),
	bgAssetId: z.string().nullable().optional(),
	map: MapConfig.optional(),
});
export type UpdateSceneRequest = z.infer<typeof UpdateSceneRequest>;

export const CreateUploadTrackRequest = z.object({
	source: z.literal("upload").optional().default("upload"),
	name: z.string().min(1),
	audioAssetId: z.string().min(1),
	type: z.enum(["bgm", "se"]),
	duration: z.number().int().min(0),
});
export type CreateUploadTrackRequest = z.infer<typeof CreateUploadTrackRequest>;

export const CreateExternalTrackRequest = z.object({
	source: MusicProvider,
	reference: z.string().trim().min(1).max(2048),
	name: z.string().trim().min(1).max(200).optional(),
	type: z.enum(["bgm", "se"]),
});
export type CreateExternalTrackRequest = z.infer<
	typeof CreateExternalTrackRequest
>;

export const CreateTrackRequest = z.union([
	CreateUploadTrackRequest,
	CreateExternalTrackRequest,
]);
export type CreateTrackRequest = z.infer<typeof CreateTrackRequest>;

export const UpdateTrackRequest = z.object({
	name: z.string().min(1).optional(),
	audioAssetId: z.string().min(1).optional(),
	type: z.enum(["bgm", "se"]).optional(),
	duration: z.number().int().min(0).optional(),
});
export type UpdateTrackRequest = z.infer<typeof UpdateTrackRequest>;

export const CreateHandoutRequest = z.object({
	title: z.string().min(1),
	content: z.string(),
	imageAssetId: z.string().nullable().optional(),
});
export type CreateHandoutRequest = z.infer<typeof CreateHandoutRequest>;

export const UpdateHandoutRequest = z.object({
	title: z.string().min(1).optional(),
	content: z.string().optional(),
	imageAssetId: z.string().nullable().optional(),
});
export type UpdateHandoutRequest = z.infer<typeof UpdateHandoutRequest>;

export const LinkModuleCharacterRequest = z.object({
	characterId: z.string().min(1),
});
export type LinkModuleCharacterRequest = z.infer<
	typeof LinkModuleCharacterRequest
>;

export const ModuleDto = z.object({
	id: z.string(),
	name: z.string(),
	description: z.string(),
	ruleId: RuleId,
	themeId: ThemeId.nullable(),
	sourceTemplateId: z.string().nullable().optional(),
	sourceTemplateVersion: z.number().int().nullable().optional(),
	createdAt: z.number().int(),
});
export type ModuleDto = z.infer<typeof ModuleDto>;

export const SceneDto = z.object({
	id: z.string(),
	moduleId: z.string(),
	name: z.string(),
	sortOrder: z.number().int(),
	bgAssetId: z.string().nullable(),
	kind: SceneKind.default("stage"),
	map: MapConfig.nullable().default(null),
	createdAt: z.number().int(),
});
export type SceneDto = z.infer<typeof SceneDto>;

export const TrackDto = z.object({
	id: z.string(),
	moduleId: z.string(),
	name: z.string(),
	source: TrackSource,
	audioAssetId: z.string().nullable(),
	coverAssetId: z.string().nullable().default(null),
	coverUrl: z.string().url().nullable().default(null),
	externalId: z.string().nullable(),
	artists: z.array(z.string()),
	album: z.string().nullable(),
	sourceUrl: z.string().url().nullable(),
	type: z.enum(["bgm", "se"]),
	duration: z.number().int(),
	audioSize: z.number().int().nullable(),
	audioUploadedAt: z.number().int().nullable(),
	createdAt: z.number().int(),
});
export type TrackDto = z.infer<typeof TrackDto>;

/** GM 曲库的跨模组列表项：曲目 + 所属模组名，供“全部曲目”视图展示。 */
export const GmTrackLibraryItemDto = TrackDto.extend({
	moduleName: z.string(),
});
export type GmTrackLibraryItemDto = z.infer<typeof GmTrackLibraryItemDto>;

export const ModuleSummaryDto = z.object({
	moduleId: z.string(),
	sceneCount: z.number().int(),
	handoutCount: z.number().int(),
	trackCount: z.number().int(),
	characterCount: z.number().int(),
	coverAssetId: z.string().nullable(),
	updatedAt: z.number().int(),
});
export type ModuleSummaryDto = z.infer<typeof ModuleSummaryDto>;

export const CatalogHandoutDto = HandoutDto.extend({
	moduleId: z.string(),
	createdAt: z.number().int(),
});
export type CatalogHandoutDto = z.infer<typeof CatalogHandoutDto>;

export const ModuleCharacterLinkDto = z.object({
	id: z.string(),
	moduleId: z.string(),
	characterId: z.string(),
	createdAt: z.number().int(),
});
export type ModuleCharacterLinkDto = z.infer<typeof ModuleCharacterLinkDto>;
