import {
	createGrid,
	levelOfDoc,
	measureTokenDistance,
	measureTokenToPointDistance,
	NEUTRAL_MEASUREMENT_POLICY,
	type SceneLevelId,
	TemplateData,
	testPointToTokenOcclusion,
	testTokenOcclusion,
	testTokenToPointOcclusion,
	TokenData,
	tokenCovered,
	WallData,
	WallQuadtree,
	type MeasurementPolicy,
} from "@cogm/shared";
import { DrizzleMapsRepository, parseMapConfig } from "@/modules/maps";
import type { CommandHandlerContext } from "@/modules/realtime";
import { AppError } from "@/platform/errors/app-error";
import type {
	MapSpatialQuery,
	MapSpatialResult,
	MapTargetSpatialRelation,
} from "@/rules/rule-system";

export async function readActivityTargets(
	ctx: CommandHandlerContext,
	input: {
		templateId?: string;
		expected?: {
			shape: string;
			distance: number;
			width?: number;
			angle?: number;
			direction?: number;
		};
	},
	measurement: MeasurementPolicy | undefined,
) {
	const sceneId = ctx.session.currentSessionSceneId;
	if (!sceneId) return null;
	const repo = new DrizzleMapsRepository(ctx.tx);
	const scene = await repo.findSessionScene(ctx.sessionId, sceneId);
	if (!scene) return null;
	const ref = { kind: "session", id: scene.id } as const;
	const gm = ctx.actor.type === "user" && ctx.actor.role === "gm";
	const tokens = (await repo.listDocs(ref, "tokens")).flatMap((row) => {
		if (row.hidden && !gm) return [];
		const token = TokenData.safeParse(row.data).data;
		return token?.characterId ? [token] : [];
	});
	const visible = [
		...new Set(tokens.flatMap(({ characterId }) => characterId ?? [])),
	];
	if (!input.templateId) return { visible, covered: [] };
	const [doc] = await repo.findDocs(ref, "templates", [input.templateId]);
	const template = TemplateData.safeParse(doc?.data).data;
	const expected = input.expected;
	const isOwner =
		ctx.actor.type === "user" && doc?.createdBy === ctx.actor.userId;
	if (!template || !expected || (!gm && (!isOwner || doc?.hidden))) {
		throw new AppError(
			"ACTIVITY_TEMPLATE_INVALID",
			"Activity template is unavailable",
			400,
		);
	}
	const config = parseMapConfig(scene.mapJson);
	const templateLevel = levelOfDoc(config, template);
	const factor =
		measurement?.defaultUnits === "ft" &&
		/^(m|meters?|metres?|米)$/i.test(config.grid.units)
			? 0.3048
			: 1;
	const near = (left: number, right: number) => Math.abs(left - right) < 0.01;
	if (
		template.shape !== expected.shape ||
		!near(template.distance, expected.distance * factor) ||
		(expected.width !== undefined &&
			!near(template.width, expected.width * factor)) ||
		(expected.angle !== undefined && !near(template.angle, expected.angle)) ||
		(expected.direction !== undefined &&
			!near(template.direction, expected.direction))
	) {
		throw new AppError(
			"ACTIVITY_TEMPLATE_INVALID",
			"Activity template shape or size does not match",
			400,
		);
	}
	const grid = createGrid(config.grid);
	const covered = tokens.filter((token) =>
		levelOfDoc(config, token) === templateLevel && tokenCovered(
			grid,
			template,
			token,
			measurement ?? NEUTRAL_MEASUREMENT_POLICY,
		),
	);
	return {
		visible,
		covered: [
			...new Set(covered.flatMap(({ characterId }) => characterId ?? [])),
		],
	};
}

/**
 * 规则无关的服务端地图空间查询：
 * - 仅读取当前活动地图实例中对发起者可见的文档（非 GM 严禁读取 hidden token / hidden wall / hidden template）；
 * - 仅当角色在当前场景下恰好绑定唯一可见 token 时参与自动测距与遮挡判定；
 * - 跨楼层不自动测距与判墙，由规则层回退手动旧流程。
 */
export async function readMapSpatial(
	ctx: CommandHandlerContext,
	input: MapSpatialQuery,
	measurement: MeasurementPolicy | undefined,
): Promise<MapSpatialResult | null> {
	const sceneId = ctx.session.currentSessionSceneId;
	if (!sceneId) return null;
	const repo = new DrizzleMapsRepository(ctx.tx);
	const scene = await repo.findSessionScene(ctx.sessionId, sceneId);
	if (!scene) return null;
	const ref = { kind: "session", id: scene.id } as const;
	const gm = ctx.actor.type === "user" && ctx.actor.role === "gm";
	const tokensByCharacter = new Map<string, TokenData[]>();
	for (const row of await repo.listDocs(ref, "tokens")) {
		if (row.hidden && !gm) continue;
		const token = TokenData.safeParse(row.data).data;
		if (!token?.characterId) continue;
		const list = tokensByCharacter.get(token.characterId);
		if (list) list.push(token);
		else tokensByCharacter.set(token.characterId, [token]);
	}
	const uniqueToken = (characterId: string): TokenData | undefined => {
		const list = tokensByCharacter.get(characterId);
		return list?.length === 1 ? list[0] : undefined;
	};
	const config = parseMapConfig(scene.mapJson);
	const grid = createGrid(config.grid);
	const policy = measurement ?? NEUTRAL_MEASUREMENT_POLICY;
	const diagonalsOverride = config.measurement.diagonals;
	const units = config.grid.units;

	const walls = (await repo.listDocs(ref, "walls")).flatMap((row) => {
		if (row.hidden && !gm) return [];
		const wall = WallData.safeParse(row.data).data;
		return wall ? [wall] : [];
	});
	const wallsByLevel = new Map<SceneLevelId, WallQuadtree<WallData>>();
	const wallTreeForLevel = (level: SceneLevelId): WallQuadtree<WallData> => {
		let tree = wallsByLevel.get(level);
		if (!tree) {
			tree = new WallQuadtree(
				walls.filter((wall) => levelOfDoc(config, wall) === level),
			);
			wallsByLevel.set(level, tree);
		}
		return tree;
	};

	const originToken = uniqueToken(input.originCharacterId);
	const originLevel = originToken ? levelOfDoc(config, originToken) : undefined;
	const targets: Record<string, MapTargetSpatialRelation> = {};
	const targetIds = [...new Set(input.targetCharacterIds)];

	if (input.templateId) {
		const [doc] = await repo.findDocs(ref, "templates", [input.templateId]);
		const template = TemplateData.safeParse(doc?.data).data;
		const isOwner =
			ctx.actor.type === "user" && doc?.createdBy === ctx.actor.userId;
		if (!template || (!gm && (!isOwner || doc?.hidden))) {
			return { targets };
		}
		const templateLevel = levelOfDoc(config, template);
		const templatePoint = { x: template.x, y: template.y };
		const levelWalls = wallTreeForLevel(templateLevel);
		let templateOrigin: MapTargetSpatialRelation | undefined;
		if (originToken && originLevel === templateLevel) {
			templateOrigin = {
				distance: measureTokenToPointDistance(
					grid,
					originToken,
					templatePoint,
					policy,
					diagonalsOverride,
					originToken.elevation,
				),
				units,
				occlusion: testTokenToPointOcclusion(
					originToken,
					templatePoint,
					grid.size,
					levelWalls,
				),
			};
		}
		for (const targetId of targetIds) {
			const targetToken = uniqueToken(targetId);
			if (!targetToken || levelOfDoc(config, targetToken) !== templateLevel) {
				continue;
			}
			const distance =
				originToken && originLevel === templateLevel
					? measureTokenDistance(
							grid,
							originToken,
							targetToken,
							policy,
							diagonalsOverride,
						)
					: measureTokenToPointDistance(
							grid,
							targetToken,
							templatePoint,
							policy,
							diagonalsOverride,
							targetToken.elevation,
						);
			targets[targetId] = {
				distance,
				units,
				occlusion: testPointToTokenOcclusion(
					templatePoint,
					targetToken,
					grid.size,
					levelWalls,
				),
			};
		}
		return templateOrigin ? { targets, templateOrigin } : { targets };
	}

	if (!originToken) return { targets };
	const levelWalls = wallTreeForLevel(originLevel!);
	for (const targetId of targetIds) {
		if (targetId === input.originCharacterId) {
			targets[targetId] = {
				distance: 0,
				units,
				occlusion: {
					blockedCorners: 0,
					centerBlocked: false,
					fullyBlocked: false,
				},
			};
			continue;
		}
		const targetToken = uniqueToken(targetId);
		if (!targetToken || levelOfDoc(config, targetToken) !== originLevel) {
			continue;
		}
		targets[targetId] = {
			distance: measureTokenDistance(
				grid,
				originToken,
				targetToken,
				policy,
				diagonalsOverride,
			),
			units,
			occlusion: testTokenOcclusion(
				originToken,
				targetToken,
				grid.size,
				levelWalls,
			),
		};
	}
	return { targets };
}
