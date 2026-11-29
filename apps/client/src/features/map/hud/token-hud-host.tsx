import { Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { CharacterSheetPanel } from "@/features/session-live/character-sheet-panel";
import { GmStateEditor } from "@/features/gm-console/gm-state-editor";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { useMediaQuery } from "@/lib/use-media-query";
import type { MapViewInfo } from "../engine/layers";
import { useExternalList } from "../host/use-external-list";
import {
	type MapSession,
	useEngineSelection,
	useEngineTargets,
	useMapSession,
	useTokenDocsVersion,
} from "../map-session";
import { TokenSensesDialog } from "../edit/token-senses-dialog";
import { useToolMode } from "../scene-tools/use-observable";
import { TokenHud } from "./token-hud";
import { TokenRingMenu, type RingAction, type RingItem } from "./token-ring-menu";
import { TokenStatusPicker } from "./token-status-picker";
import {
	deleteTokens,
	editableTokens,
	toggleListItem,
	tokensOf,
	updateTokens,
} from "./token-updates";
import { useTokenContext } from "./use-token-context";
import { nameplateText } from "../tokens/token-display";
import type { TokenDoc } from "../tokens/token-geometry";

/** 主指针是触屏（粗糙指针）的设备用长按环形菜单，其余（含无指针信息的环境）用浮动 HUD */
const COARSE_POINTER = "(pointer: coarse)";

/**
 * Token 交互层的 React 宿主：桌面浮动 HUD、触屏环形菜单，以及它们共用的对话框
 * （人物卡、状态编辑、删除确认、状态标记抽屉）。由引擎事件驱动，不持有地图数据。
 */
export function TokenHudHost() {
	useI18nVersion();
	const session = useMapSession();
	const selecting = useToolMode(session) === "select";
	const selection = useEngineSelection(session);
	const targets = useEngineTargets(session);
	const version = useTokenDocsVersion(session);
	const coarsePointer = useMediaQuery(COARSE_POINTER, false);

	const [ring, setRing] = useState<{ tokenId: string; x: number; y: number } | null>(null);
	const [sheetFor, setSheetFor] = useState<string | null>(null);
	const [sensesFor, setSensesFor] = useState<string | null>(null);
	const [stateFor, setStateFor] = useState<string | null>(null);
	const [deleteIds, setDeleteIds] = useState<readonly string[] | null>(null);
	const [statusFor, setStatusFor] = useState<string | null>(null);
	const characters = useExternalList(session?.host.characters);

	// biome-ignore lint/correctness/useExhaustiveDependencies: version 变化代表 token 文档有更新
	const tokens = useMemo(
		() => (session ? tokensOf(session, selection) : []),
		[session, selection, version],
	);
	// 视图信息每帧都变：只有浮动 HUD 或环形菜单在显示时才订阅，否则平移会让整个宿主（含各对话框）逐帧重渲染
	const view = useViewInfo(
		session,
		selecting && ((!coarsePointer && tokens.length > 0) || ring !== null),
	);

	useEffect(() => {
		if (!session) {
			return;
		}
		const { events } = session.engine;
		const offs = [
			events.on("token-menu", ({ tokenId, screen }) =>
				setRing({ tokenId, x: screen.x, y: screen.y }),
			),
			events.on("delete-request", ({ ids }) => setDeleteIds(ids)),
			events.on("command-error", ({ error }) =>
				toast.error(errorText(error, "map.token.updateFailed")),
			),
		];
		return () => {
			for (const off of offs) {
				off();
			}
		};
	}, [session]);

	// 选择变化或切换工具时收起环形菜单。
	useEffect(() => {
		setRing((current) =>
			selecting && current && selection.includes(current.tokenId) ? current : null,
		);
	}, [selection, selecting]);

	if (!session) {
		return null;
	}

	const sheetCharacter = characters.find((entry) => entry.characterId === stateFor);
	const sensesToken = sensesFor ? session.store.getDoc("tokens", sensesFor) : undefined;
	const showHud = !coarsePointer && tokens.length > 0 && view !== null;
	const ringToken = ring ? tokens.find((token) => token.id === ring.tokenId) : undefined;

	return (
		<>
			{showHud ? (
				<TokenHud
					session={session}
					tokens={tokens}
					view={view}
					targets={targets}
					onOpenSheet={setSheetFor}
					onEditState={setStateFor}
					onEditSenses={setSensesFor}
					onDelete={setDeleteIds}
					onClose={() => session.engine.setSelection([])}
				/>
			) : null}
			{ring && ringToken && view ? (
				<RingHost
					session={session}
					token={ringToken}
					center={{ x: ring.x, y: ring.y }}
					view={view}
					targeted={targets.includes(ringToken.id)}
					onClose={() => setRing(null)}
					onOpenSheet={setSheetFor}
					onEditState={setStateFor}
					onEditSenses={setSensesFor}
					onStatus={setStatusFor}
					onDelete={setDeleteIds}
				/>
			) : null}

			{sensesToken ? <TokenSensesDialog key={sensesToken.id} token={sensesToken} session={session} onClose={() => setSensesFor(null)} /> : null}
			<CharacterSheetPanel
				open={sheetFor !== null}
				onOpenChange={(open) => {
					if (!open) {
						setSheetFor(null);
					}
				}}
				initialCharacterId={sheetFor}
			/>
			<GmStateEditor
				character={sheetCharacter ?? null}
				open={stateFor !== null}
				onOpenChange={(open) => {
					if (!open) {
						setStateFor(null);
					}
				}}
			/>
			<DeleteConfirm
				session={session}
				ids={deleteIds}
				onClose={() => setDeleteIds(null)}
			/>
			<StatusDrawer
				session={session}
				tokenId={statusFor}
				onClose={() => setStatusFor(null)}
			/>
		</>
	);
}

function useViewInfo(session: MapSession | null, enabled: boolean): MapViewInfo | null {
	const [view, setView] = useState<MapViewInfo | null>(null);
	useEffect(() => {
		if (!session || !enabled) {
			setView(null);
			return;
		}
		setView(session.engine.viewInfo());
		return session.engine.events.on("viewport", setView);
	}, [session, enabled]);
	// 刚启用的那次渲染里 state 还是 null：直接读一次当前视图，避免 HUD 晚一帧出现
	return enabled && session ? (view ?? session.engine.viewInfo()) : null;
}

function RingHost({
	session,
	token,
	center,
	view,
	targeted,
	onClose,
	onOpenSheet,
	onEditState,
	onEditSenses,
	onStatus,
	onDelete,
}: {
	session: MapSession;
	token: TokenDoc;
	center: { x: number; y: number };
	view: MapViewInfo;
	targeted: boolean;
	onClose: () => void;
	onOpenSheet: (characterId: string) => void;
	onEditState: (characterId: string) => void;
	onEditSenses: (tokenId: string) => void;
	onStatus: (tokenId: string) => void;
	onDelete: (ids: readonly string[]) => void;
}) {
	const { character, rule } = useTokenContext(token);
	const { permissions } = session.store;
	const items: RingItem[] = [
		{ action: "target", label: targeted ? t("map.hud.untarget") : t("map.hud.target"), active: targeted },
	];
	if (permissions.isGm && (rule?.statusEffects?.list().length ?? 0) > 0) {
		items.push({ action: "status", label: t("map.ring.status") });
	}
	if (permissions.isGm && character) {
		items.push({ action: "hp", label: t("map.ring.hp") });
	}
	if (editableTokens(session, [token], ["rotation"]).length > 0) {
		items.push({ action: "rotate", label: t("map.ring.rotate") });
	}
	if (character?.sheet != null) {
		items.push({ action: "sheet", label: t("map.hud.openSheet") });
	}
	if (permissions.isGm) items.push({ action: "senses", label: "视野与光照" });
	if (permissions.canDelete("tokens", token)) {
		items.push({ action: "delete", label: t("map.hud.delete"), danger: true });
	}

	function select(action: RingAction) {
		onClose();
		switch (action) {
			case "target":
				session.engine.toggleTarget(token.id);
				break;
			case "status":
				onStatus(token.id);
				break;
			case "hp":
				if (character) onEditState(character.characterId);
				break;
			case "rotate":
				void updateTokens(session, [token], {
					rotation: (((token.rotation + 45) % 360) + 360) % 360,
				});
				break;
			case "sheet":
				if (character) onOpenSheet(character.characterId);
				break;
			case "senses":
				onEditSenses(token.id);
				break;
			case "delete":
				onDelete([token.id]);
				break;
		}
	}

	return (
		<TokenRingMenu
			center={center}
			container={view.screen}
			items={items}
			onSelect={select}
			onClose={onClose}
		/>
	);
}

function DeleteConfirm({
	session,
	ids,
	onClose,
}: {
	session: MapSession;
	ids: readonly string[] | null;
	onClose: () => void;
}) {
	const tokens = ids ? tokensOf(session, ids) : [];
	const first = tokens[0];
	const hasInstance = tokens.some((token) => !token.linked && token.characterId !== null);
	return (
		<ConfirmDialog
			open={ids !== null && tokens.length > 0}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
			icon={Trash2}
			title={
				tokens.length > 1
					? t("map.hud.deleteTitleMany", { count: tokens.length })
					: t("map.hud.deleteTitle", {
							name: nameplateText(first?.name ?? "") ?? t("map.token.unnamed"),
						})
			}
			description={
				hasInstance
					? t("map.hud.deleteDescriptionInstance")
					: t("map.hud.deleteDescription")
			}
			confirmLabel={t("map.hud.delete")}
			confirmIcon={Trash2}
			onConfirm={() => {
				const pending = ids ?? [];
				onClose();
				void deleteTokens(session, pending);
			}}
		/>
	);
}

function StatusDrawer({
	session,
	tokenId,
	onClose,
}: {
	session: MapSession;
	tokenId: string | null;
	onClose: () => void;
}) {
	useTokenDocsVersion(session);
	const token = tokenId ? session.store.getDoc("tokens", tokenId) : undefined;
	const { rule, state } = useTokenContext(token);
	return (
		<Drawer
			open={token !== undefined}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<DrawerContent>
				<DrawerHeader>
					<DrawerTitle>{t("map.hud.statusSheetTitle")}</DrawerTitle>
					<DrawerDescription>
						{nameplateText(token?.name ?? "") ?? t("map.token.unnamed")}
					</DrawerDescription>
				</DrawerHeader>
				<div className="px-4 pb-6">
					{token ? (
						<TokenStatusPicker
							effects={rule?.statusEffects?.list() ?? []}
							manualIds={token.statusIds}
							stateIds={rule?.statusEffects?.activeIds(state) ?? []}
							onToggle={(id) =>
								void updateTokens(session, [token], {
									statusIds: toggleListItem(token.statusIds, id, 24),
								})
							}
						/>
					) : null}
				</div>
			</DrawerContent>
		</Drawer>
	);
}
