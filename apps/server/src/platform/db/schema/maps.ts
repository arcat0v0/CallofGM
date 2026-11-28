import { sql } from "drizzle-orm";
import {
	index,
	integer,
	primaryKey,
	sqliteTable,
	text,
	uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { scenes } from "./catalog";
import { users } from "./identity";
import { sessions } from "./sessions";

/**
 * 团内地图实例。GM 首次切到某模组地图场景时按模板复制（copy-on-first-use），
 * 团内新建的地图 `module_scene_id` 为空。团内修改不回写模组。
 */
export const sessionScenes = sqliteTable(
	"session_scenes",
	{
		id: text("id").primaryKey(),
		sessionId: text("session_id")
			.notNull()
			.references(() => sessions.id),
		moduleSceneId: text("module_scene_id").references(() => scenes.id),
		name: text("name").notNull(),
		mapJson: text("map_json").notNull(),
		sortOrder: integer("sort_order").notNull().default(0),
		deletedAt: integer("deleted_at"),
		createdAt: integer("created_at").notNull(),
		updatedAt: integer("updated_at").notNull(),
		explorationRevision: integer("exploration_revision").notNull().default(0),
	},
	(table) => [
		index("session_scenes_session_idx").on(table.sessionId),
		uniqueIndex("session_scenes_session_module_scene_uq").on(
			table.sessionId,
			table.moduleSceneId,
		),
	],
);

export const sceneFogExplorations = sqliteTable(
	"scene_fog_explorations",
	{
		sceneId: text("scene_id").notNull().references(() => sessionScenes.id, { onDelete: "cascade" }),
		userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
		levelId: text("level_id").notNull().default(""),
		width: integer("width"),
		height: integer("height"),
		runsJson: text("runs_json"),
		revision: integer("revision").notNull().default(0),
		/** 即使 GM 清图，仍保留上一次上传时间用于限频。 */
		uploadedAt: integer("uploaded_at"),
	},
	(table) => [primaryKey({ columns: [table.sceneId, table.userId, table.levelId] })],
);

function sceneDocTable(name: string) {
	return sqliteTable(
		name,
		{
			id: text("id").primaryKey(),
			/** 团内实例（与 module_scene_id 二选一） */
			sessionSceneId: text("session_scene_id").references(
				() => sessionScenes.id,
			),
			/** 模组地图模板 */
			moduleSceneId: text("module_scene_id").references(() => scenes.id),
			dataJson: text("data_json").notNull(),
			// JSON remains the document source for snapshots, copies and history restores.
			levelId: text("level_id").generatedAlwaysAs(sql`json_extract(data_json, '$.levelId')`, { mode: "virtual" }),
			sort: integer("sort").notNull().default(0),
			hidden: integer("hidden").notNull().default(0),
			createdBy: text("created_by"),
			createdAt: integer("created_at").notNull(),
			updatedAt: integer("updated_at").notNull(),
			deletedAt: integer("deleted_at"),
		},
		(table) => [
			index(`${name}_session_scene_idx`).on(table.sessionSceneId),
			index(`${name}_module_scene_idx`).on(table.moduleSceneId),
		],
	);
}

export const sceneTokens = sceneDocTable("scene_tokens");
export const sceneTiles = sceneDocTable("scene_tiles");
export const sceneDrawings = sceneDocTable("scene_drawings");
export const sceneTemplates = sceneDocTable("scene_templates");
export const sceneNotes = sceneDocTable("scene_notes");
export const sceneFogReveals = sceneDocTable("scene_fog_reveals");
export const sceneWalls = sceneDocTable("scene_walls");
export const sceneLights = sceneDocTable("scene_lights");
export const sceneRegions = sceneDocTable("scene_regions");
export const sceneAmbientSounds = sceneDocTable("scene_ambient_sounds");

export const sceneDocTables = {
	tokens: sceneTokens,
	tiles: sceneTiles,
	drawings: sceneDrawings,
	templates: sceneTemplates,
	notes: sceneNotes,
	fogReveals: sceneFogReveals,
	walls: sceneWalls,
	lights: sceneLights,
	regions: sceneRegions,
	ambientSounds: sceneAmbientSounds,
} as const;
