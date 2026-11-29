/**
 * 模板的提交层：放置、修改、删除都经 `SceneDocStore`（服务端权威），
 * 放置成功后把放置者的目标设为被覆盖的 token（FVTT 行为）。
 * 失败（权限、断线、越界）交给调用方提供的 `onError`，不吞掉也不假装成功。
 */
import type {
	MeasurementPolicy,
	TemplateData,
	TemplateGeometry,
} from "@cogm/shared";
import type { MapEngine } from "../engine/map-engine";
import type { SceneDocStore } from "../store/scene-doc-store";
import { createMeasureContext, type MeasureContext } from "./measure-context";
import { coveredTokens } from "./template-model";
import {
	DEFAULT_TEMPLATE_COLOR_PRESET,
	paramsToGeometry,
	presetHex,
} from "./template-params";
import type { TemplateSettings } from "./template-settings";
import {
	canEditTemplate,
	canPlaceTemplate,
	canRemoveTemplate,
	type TemplateDoc,
} from "./template-permissions";

export type TemplateActionStore = Pick<
	SceneDocStore,
	"create" | "update" | "remove" | "getDocs" | "getDoc" | "permissions"
>;
export type TemplateActionEngine = Pick<MapEngine, "setTargets">;

export interface TemplateActionDeps {
	engine: TemplateActionEngine;
	store: TemplateActionStore;
	onError: (error: unknown) => void;
}

/** 可编辑后提交的模板字段 */
export type TemplatePatch = Partial<
	Pick<
		TemplateData,
		"shape" | "x" | "y" | "distance" | "angle" | "direction" | "width" | "color"
	>
>;

/** 放置一个模板，并把目标设为被它覆盖的 token；返回新模板 id，没有权限或失败返回 null */
export async function placeTemplate(
	deps: TemplateActionDeps,
	measure: MeasureContext,
	geometry: TemplateGeometry,
	options: { color: string; angle?: number; width?: number },
): Promise<string | null> {
	const { engine, store, onError } = deps;
	if (!canPlaceTemplate(store.permissions)) {
		return null;
	}
	const covered = coveredTokens(measure, geometry, store.getDocs("tokens"));
	try {
		const [id] = await store.create("templates", [
			{
				shape: geometry.shape,
				x: geometry.x,
				y: geometry.y,
				distance: geometry.distance,
				direction: geometry.direction,
				// 圆 / 线 / 矩形不用的字段也带上，改形状时不丢参数
				angle: geometry.angle ?? options.angle,
				width: geometry.width ?? options.width,
				color: options.color,
			},
		]);
		engine.setTargets(covered.map((token) => token.id));
		return id ?? null;
	} catch (error) {
		onError(error);
		return null;
	}
}

/** 修改自己有权限修改的模板 */
export async function updateTemplate(
	deps: TemplateActionDeps,
	template: TemplateDoc,
	patch: TemplatePatch,
): Promise<boolean> {
	const { store, onError } = deps;
	if (!canEditTemplate(store.permissions, template)) {
		return false;
	}
	try {
		await store.update("templates", [{ id: template.id, ...patch }]);
		return true;
	} catch (error) {
		onError(error);
		return false;
	}
}

export async function removeTemplate(
	deps: TemplateActionDeps,
	template: TemplateDoc,
): Promise<boolean> {
	const { store, onError } = deps;
	if (!canRemoveTemplate(store.permissions, template)) {
		return false;
	}
	try {
		await store.remove("templates", [template.id]);
		return true;
	} catch (error) {
		onError(error);
		return false;
	}
}

/** 触屏：确认待放置的预览，按面板参数在待确认点放下模板 */
export async function confirmPendingTemplate(
	deps: TemplateActionDeps & {
		engine: TemplateActionEngine & Pick<MapEngine, "config" | "colors">;
		settings: TemplateSettings;
		getPolicy: () => MeasurementPolicy | null;
	},
): Promise<string | null> {
	const { engine, settings, getPolicy } = deps;
	const pending = settings.getSnapshot().pending;
	if (!pending) {
		return null;
	}
	const measure = createMeasureContext(engine.config, getPolicy());
	const params = settings.resolve(
		measure.grid,
		presetHex(engine.colors, DEFAULT_TEMPLATE_COLOR_PRESET),
	);
	settings.setPending(null);
	return placeTemplate(deps, measure, paramsToGeometry(params, pending), {
		color: params.color,
		angle: params.angle,
		width: params.width,
	});
}
