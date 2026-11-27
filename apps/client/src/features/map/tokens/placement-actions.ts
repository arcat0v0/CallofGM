/**
 * 放置 token 的执行层：读取场景 / 视图 / 规则默认值，调用纯逻辑 `planPlacement`，
 * 再经 `SceneDocStore.create` 提交（服务端权威）。放置面板与画布拖放共用。
 */
import type { MapPoint, SnapshotCharacter } from "@cogm/shared";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapSession } from "../map-session";
import {
	type PlacementSource,
	planPlacement,
} from "./placement";
import { tokenCenter } from "./token-geometry";

/** 拖放时挂在 dataTransfer 上的自定义类型 */
export const TOKEN_SOURCE_MIME = "application/x-cogm-token-source";

export function encodeTokenSource(source: PlacementSource): string {
	return JSON.stringify(source);
}

/** 解析拖放载荷；格式不对返回 null（忽略来路不明的拖放） */
export function decodeTokenSource(raw: string): PlacementSource | null {
	try {
		const value = JSON.parse(raw) as Partial<PlacementSource> | null;
		if (
			value &&
			typeof value.characterId === "string" &&
			typeof value.name === "string" &&
			(value.kind === "linked" || value.kind === "spawn")
		) {
			return value as PlacementSource;
		}
	} catch {
		// 忽略
	}
	return null;
}

/** 团内人物 → 关联 token 的来源（PC 取认领席位的账号作为所有者） */
export function linkedSource(character: SnapshotCharacter): PlacementSource {
	const defaultPortrait =
		character.portraits.find((portrait) => portrait.isDefault) ??
		character.portraits[0];
	return {
		kind: "linked",
		characterId: character.characterId,
		name: character.name,
		img: defaultPortrait?.portraitAssetId ?? null,
		role: character.kind,
		ownerUserId:
			character.kind === "pc" && character.claim?.holderKind === "user"
				? character.claim.holderId
				: null,
	};
}

/**
 * 在场景中放置一个 token。`point` 缺省为当前视野中央；返回新建 token 的 id。
 * 抛出的错误由调用方提示（权限、越界、来源无效等）。
 */
export async function placeToken(
	session: MapSession,
	source: PlacementSource,
	options: { point?: MapPoint; snap?: boolean } = {},
): Promise<string[]> {
	const { engine, store } = session;
	const grid = gridFromConfig(engine.config.grid);
	const ruleId = usePlayStore.getState().ruleId;
	const defaultBarKeys = getRuleComponent(ruleId)?.tokenBars?.defaultKeys() ?? [];
	const input = planPlacement(source, {
		grid,
		center: options.point ?? engine.getView().center,
		canvas: engine.canvasBounds,
		occupied: store
			.getDocs("tokens")
			.map((token) => tokenCenter(token, grid.size)),
		defaultBarKeys,
		...(options.snap === undefined ? {} : { snap: options.snap }),
	});
	return store.create("tokens", [input]);
}
