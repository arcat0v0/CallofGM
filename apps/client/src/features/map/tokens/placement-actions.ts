/**
 * 放置 token 的执行层：读取场景 / 视图 / 规则默认值，调用纯逻辑 `planPlacement`，
 * 再经 `SceneDocStore.create` 提交（服务端权威）。放置面板与画布拖放共用。
 */
import type { MapPoint, SnapshotCharacter } from "@cogm/shared";
import { getRuleComponent } from "@/rules/registry";
import { gridFromConfig } from "../engine/renderers/grid-lines";
import type { MapSession } from "../map-session";
import { type PlacementSource, planPlacement } from "./placement";
import { tokenCenter } from "./token-geometry";

/** 拖放时挂在 dataTransfer 上的自定义类型 */
export const TOKEN_SOURCE_MIME = "application/x-cogm-token-source";

/** 命令已被接受，但无法确认本地可见的棋子，提示先核对地图以免重复放置。 */
export class PlacementSyncError extends Error {}

/** 团内人物 → 关联 token 的来源（PC 取认领席位的账号作为所有者） */
export function linkedSource(character: SnapshotCharacter): PlacementSource {
	const defaultPortrait =
		character.portraits.find((portrait) => portrait.isDefault) ?? character.portraits[0];
	return {
		kind: "linked",
		characterId: character.characterId,
		name: character.name,
		img: defaultPortrait?.portraitAssetId ?? null,
		role: character.kind,
		ownerUserId:
			character.kind === "pc" && character.claim?.holderKind === "user" ? character.claim.holderId : null,
	};
}

/**
 * 在场景中放置一个 token。`point` 缺省为当前视野中央；返回新建 token 的 id。
 * 切图、切层或退出放置面板时放弃后续选中，返回空数组。提交失败由调用方提示。
 */
export async function placeToken(
	session: MapSession,
	source: PlacementSource,
	options: { point?: MapPoint; snap?: boolean; signal?: AbortSignal } = {},
): Promise<string[]> {
	const { engine, store } = session;
	const sceneId = store.getSceneId();
	const levelId = store.getLevelId?.();
	const current = () =>
		!engine.isDestroyed &&
		!options.signal?.aborted &&
		store.permissions.isGm &&
		sceneId === store.getSceneId() &&
		levelId === store.getLevelId?.();
	if (!sceneId || !current()) return [];
	const grid = gridFromConfig(engine.config.grid);
	const ruleId = session.host.getRuleId();
	const defaultBarKeys = getRuleComponent(ruleId)?.tokenBars?.defaultKeys() ?? [];
	const input = planPlacement(source, {
		grid,
		center: options.point ?? engine.getView().center,
		canvas: engine.canvasBounds,
		occupied: store.getDocs("tokens").map((token) => tokenCenter(token, grid.size)),
		defaultBarKeys,
		...(options.snap === undefined ? {} : { snap: options.snap }),
	});

	// 模组 REST 先写文档后返回 ID，团内 WS 回执和文档广播的先后顺序不固定。
	// 从提交开始监听 reset，避免中途切走又回来时，旧回执仍抢走当前选择。
	let reset = false;
	let check: (() => void) | undefined;
	const unsubscribe = store.subscribe((change) => {
		if (change.type === "reset") reset = true;
		check?.();
	});
	try {
		const ids = await store.create("tokens", [input]);
		if (reset || !current()) return [];
		const id = ids[0];
		if (!id) throw new PlacementSyncError();
		if (!store.getDoc("tokens", id)) {
			await new Promise<void>((resolve) => {
				const finish = () => {
					clearTimeout(timer);
					options.signal?.removeEventListener("abort", finish);
					resolve();
				};
				const timer = setTimeout(finish, 5000);
				options.signal?.addEventListener("abort", finish, { once: true });
				check = () => {
					if (reset || !current() || store.getDoc("tokens", id)) finish();
				};
			});
		}
		if (reset || !current()) return [];
		if (!store.getDoc("tokens", id)) throw new PlacementSyncError();
		engine.setToolMode("select");
		engine.setSelection([id]);
		return ids;
	} finally {
		unsubscribe();
	}
}
