import {
	createGrid,
	levelOfDoc,
	NEUTRAL_MEASUREMENT_POLICY,
	TemplateData,
	TokenData,
	tokenCovered,
	type MeasurementPolicy,
} from "@cogm/shared";
import { DrizzleMapsRepository, parseMapConfig } from "@/modules/maps";
import type { CommandHandlerContext } from "@/modules/realtime";
import { AppError } from "@/platform/errors/app-error";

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
