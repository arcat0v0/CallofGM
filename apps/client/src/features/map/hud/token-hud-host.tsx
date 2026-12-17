import { Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import {
	Drawer,
	DrawerContent,
	DrawerDescription,
	DrawerHeader,
	DrawerTitle,
} from "@/components/ui/drawer";
import { CharacterSheetPanel } from "@/features/session-live/character-sheet-panel";
import { GmStateEditor } from "@/features/gm-console/gm-state-editor";
import { TurnTrackerPanel } from "@/features/turn-tracker/turn-tracker-panel";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";
import { useMediaQuery } from "@/lib/use-media-query";
import { getRuleComponent } from "@/rules/registry";
import { usePlayStore } from "@/stores/play-store";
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
import {
	focusActiveCombatant,
	visibleActiveCombatantToken,
} from "../turn/turn-sync";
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
import { canOpenSheet, useTokenContext } from "./use-token-context";
import { nameplateText } from "../tokens/token-display";
import type { TokenDoc } from "../tokens/token-geometry";

/** 主指针是触屏（粗糙指针）的设备用长按环形菜单，其余（含无指针信息的环境）用浮动 HUD */
const COARSE_POINTER = "(pointer: coarse)";
const NARROW_VIEWPORT = "(max-width: 639px)";

type Overlay =
	| { kind: "properties"; tokenId?: string }
	| { kind: "ring"; tokenId: string; center: { x: number; y: number } }
	| { kind: "sheet" | "state"; tokenId: string; characterId: string }
	| { kind: "senses" | "status"; tokenId: string }
	| { kind: "turn" }
	| { kind: "delete"; ids: readonly string[] };

/** 操作条是桌面默认态。属性、触屏菜单与对话框互斥，共用同一份选择与权限。 */
export function TokenHudHost() {
	useI18nVersion();
	const rawSession = useMapSession();
	const session = rawSession && !rawSession.engine.isDestroyed ? rawSession : null;
	const selecting = useToolMode(session) === "select";
	const selection = useEngineSelection(session);
	const targets = useEngineTargets(session);
	const version = useTokenDocsVersion(session);
	const coarsePointer = useMediaQuery(COARSE_POINTER, false);
	const narrowViewport = useMediaQuery(NARROW_VIEWPORT, false);
	const characters = useExternalList(session?.host.characters);
	const turnTracker = usePlayStore((state) => state.turnTracker);
	const sessionRuleId = usePlayStore((state) => state.ruleId);
	const sessionRuleState = usePlayStore((state) => state.ruleState);
	const sessionStatus = usePlayStore((state) => state.status);
	const [overlay, setOverlay] = useState<Overlay | null>(null);
	const [dragging, setDragging] = useState(false);
	const [visionVersion, setVisionVersion] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: version 变化代表 token 文档有更新
	const tokens = useMemo(
		() => (session ? tokensOf(session, selection) : []),
		[session, selection, version],
	);

	const isSession = session?.host.kind === "session";
	const isGm = session?.store.permissions.isGm ?? false;
	const visible = selecting && !dragging && tokens.length > 0;
	const sessionRule = isSession ? getRuleComponent(sessionRuleId) : null;
	const canOpenTurnTracker = Boolean(
		isSession &&
			sessionStatus !== "ended" &&
			sessionRule?.turnTrackerControls &&
			(isGm ||
				turnTracker?.active ||
				Boolean(sessionRule.playerTurnTrackerLabel?.(sessionRuleState))),
	);

	useEffect(() => {
		setOverlay(null);
		setDragging(false);
		if (!session || session.engine.isDestroyed) return;
		const { events } = session.engine;
		const close = () => setOverlay(null);
		const offs = [
			// 选择与右键动作可能在一次 React 提交前连续派发。按事件顺序收起旧面板，
			// 用事件指定的棋子查找人物，避免读到上一次渲染的选择。
			events.on("selection", close),
			events.on("tool", close),
			events.on("token-dragging", ({ active }) => {
				setDragging(active);
				if (active) close();
			}),
			events.on("token-open", ({ tokenId, action }) => {
				if (action === "properties") {
					setOverlay({ kind: "properties", tokenId });
					return;
				}
				const characterId = session.store.getDoc("tokens", tokenId)?.characterId;
				setOverlay(characterId ? { kind: "sheet", tokenId, characterId } : null);
			}),
			events.on("token-menu", ({ tokenId, screen }) =>
				setOverlay({ kind: "ring", tokenId, center: screen }),
			),
			events.on("delete-request", ({ ids }) => setOverlay({ kind: "delete", ids })),
			events.on("command-error", ({ error }) =>
				toast.error(errorText(error, "map.token.updateFailed")),
			),
		];
		return () => {
			for (const off of offs) off();
		};
	}, [session]);

	// 仅在团内有进行中战斗且 HUD 可见时跟踪视野与图层变化，保证「定位当前行动者」可见性实时准确
	useEffect(() => {
		if (
			!session ||
			session.engine.isDestroyed ||
			!isSession ||
			!visible ||
			!turnTracker?.active
		) {
			return;
		}
		const bump = () => setVisionVersion((current) => current + 1);
		const offVision = session.engine.events.on("vision", bump);
		const offLayers = session.engine.events.on("layers", bump);
		return () => {
			offVision();
			offLayers();
		};
	}, [session, isSession, visible, turnTracker?.active]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: version/visionVersion 触发重新判断可见行动者
	const canFocusActiveTurn = useMemo(
		() =>
			Boolean(
				session &&
					!session.engine.isDestroyed &&
					isSession &&
					turnTracker?.active &&
					visibleActiveCombatantToken(session, turnTracker, selection) !== null,
			),
		[session, isSession, turnTracker, selection, version, visionVersion],
	);

	const token = overlay && "tokenId" in overlay
		? tokens.find((entry) => entry.id === overlay.tokenId)
		: undefined;
	const character = overlay && "characterId" in overlay && token?.characterId === overlay.characterId
		? characters.find((entry) => entry.characterId === overlay.characterId)
		: undefined;
	const deletable = overlay?.kind === "delete"
		? tokens.filter((entry) =>
				overlay.ids.includes(entry.id) && session?.store.permissions.canDelete("tokens", entry),
			)
		: [];

	function canShowOverlay() {
		switch (overlay?.kind) {
			case "properties":
				return overlay.tokenId ? !!token : tokens.length === selection.length;
			case "ring":
				return !!token;
			case "sheet":
				return canOpenSheet(character, isGm);
			case "state":
				return isGm && !!character;
			case "senses":
			case "status":
				return isGm && !!token;
			case "turn":
				return canOpenTurnTracker;
			case "delete":
				return deletable.length > 0;
			default:
				return true;
		}
	}
	const valid = visible && canShowOverlay();

	// 人物卡可见性被收回或文档消失时立即卸载，避免人物卡选择器回退到列表首项。
	useEffect(() => {
		if (!valid && overlay) setOverlay(null);
	}, [valid, overlay]);

	const expanded = overlay?.kind === "properties";
	const showHud = expanded || (!overlay && !coarsePointer);
	const view = useViewInfo(session, valid && (showHud || overlay?.kind === "ring"));
	if (!session || !valid) return null;

	function close() {
		setOverlay(null);
	}
	function onOpenChange(open: boolean) {
		if (!open) close();
	}
	const actions = {
		onOpenSheet: (tokenId: string, characterId: string) => setOverlay({ kind: "sheet", tokenId, characterId }),
		onEditState: (tokenId: string, characterId: string) => setOverlay({ kind: "state", tokenId, characterId }),
		onEditSenses: (tokenId: string) => setOverlay({ kind: "senses", tokenId }),
		onOpenTurnTracker: () => setOverlay({ kind: "turn" }),
		onFocusActiveTurn: () => {
			if (isSession && !session.engine.isDestroyed) {
				focusActiveCombatant(session, turnTracker, selection);
			}
		},
		onDelete: (ids: readonly string[]) => setOverlay({ kind: "delete", ids }),
	};

	if (overlay?.kind === "sheet") {
		return (
			<CharacterSheetPanel
				key={overlay.characterId}
				open
				onOpenChange={onOpenChange}
				initialCharacterId={overlay.characterId}
			/>
		);
	}
	if (overlay?.kind === "state") {
		return <GmStateEditor character={character ?? null} open onOpenChange={onOpenChange} />;
	}
	if (overlay?.kind === "senses" && token) {
		return <TokenSensesDialog key={token.id} token={token} session={session} onClose={close} />;
	}
	if (overlay?.kind === "turn") {
		return (
			<TurnTrackerOverlay
				useDrawer={coarsePointer || narrowViewport}
				onClose={close}
			/>
		);
	}
	if (overlay?.kind === "delete") {
		return <DeleteConfirm session={session} tokens={deletable} onClose={close} />;
	}
	if (overlay?.kind === "status" && token) {
		return <StatusDrawer session={session} token={token} onClose={close} />;
	}
	if (!view) return null;
	if (overlay?.kind === "ring" && token) {
		return (
			<RingHost
				{...actions}
				session={session}
				token={token}
				center={overlay.center}
				view={view}
				targeted={targets.includes(token.id)}
				canOpenTurnTracker={canOpenTurnTracker}
				onOpenProperties={(tokenId) => setOverlay({ kind: "properties", tokenId })}
				onClose={close}
				onStatus={(tokenId) => setOverlay({ kind: "status", tokenId })}
			/>
		);
	}
	const hudTokens = expanded && token ? [token] : tokens;
	return (
		<TokenHud
			key={JSON.stringify(hudTokens.map((entry) => entry.id))}
			{...actions}
			session={session}
			tokens={hudTokens}
			view={view}
			targets={targets}
			expanded={expanded}
			turnTracker={isSession ? turnTracker : null}
			canOpenTurnTracker={canOpenTurnTracker}
			canFocusActiveTurn={canFocusActiveTurn}
			onExpandedChange={(open) => setOverlay(open ? { kind: "properties" } : null)}
			onClose={() => {
				if (!session.engine.isDestroyed) {
					session.engine.setSelection([]);
				}
			}}
		/>
	);
}

function useViewInfo(session: MapSession | null, enabled: boolean): MapViewInfo | null {
	const [state, setState] = useState<{ session: MapSession; view: MapViewInfo } | null>(null);
	useEffect(() => {
		if (!session || !enabled || session.engine.isDestroyed) {
			setState(null);
			return;
		}
		setState({ session, view: session.engine.viewInfo() });
		return session.engine.events.on("viewport", (info) => {
			if (!session.engine.isDestroyed) {
				setState({ session, view: info });
			}
		});
	}, [session, enabled]);
	if (!enabled || !session || session.engine.isDestroyed) {
		return null;
	}
	// 刚启用或切换新会话的那次渲染里 state 还是旧会话或 null：直接读一次当前视图，避免 HUD 晚一帧出现
	return state?.session === session ? state.view : session.engine.viewInfo();
}

function RingHost({
	session,
	token,
	center,
	view,
	targeted,
	canOpenTurnTracker,
	onClose,
	onOpenSheet,
	onEditState,
	onEditSenses,
	onOpenTurnTracker,
	onOpenProperties,
	onStatus,
	onDelete,
}: {
	session: MapSession;
	token: TokenDoc;
	center: { x: number; y: number };
	view: MapViewInfo;
	targeted: boolean;
	canOpenTurnTracker: boolean;
	onClose: () => void;
	onOpenSheet: (tokenId: string, characterId: string) => void;
	onEditState: (tokenId: string, characterId: string) => void;
	onEditSenses: (tokenId: string) => void;
	onOpenTurnTracker: () => void;
	onOpenProperties: (tokenId: string) => void;
	onStatus: (tokenId: string) => void;
	onDelete: (ids: readonly string[]) => void;
}) {
	const { character, rule } = useTokenContext(token);
	const { permissions } = session.store;
	const canRotate = editableTokens(session, [token], ["rotation"]).length > 0;
	const canChangeMovement =
		editableTokens(session, [token], ["movementMode"]).length > 0;
	const isFlying = (token.movementMode ?? "walk") === "fly";
	const items: RingItem[] = [
		{ action: "target", label: targeted ? t("map.hud.untarget") : t("map.hud.target"), active: targeted },
	];
	if (permissions.isGm && (rule?.statusEffects?.list().length ?? 0) > 0) {
		items.push({ action: "status", label: t("map.ring.status") });
	}
	if (permissions.isGm && character) {
		items.push({ action: "hp", label: t("map.ring.hp") });
	}
	if (canOpenTurnTracker) {
		items.push({ action: "combat", label: t("map.fastHud.ringCombat") });
	}
	if (canRotate) {
		items.push({ action: "rotate", label: t("map.ring.rotate") });
	}
	if (canChangeMovement) {
		items.push({
			action: "movement",
			label: isFlying
				? t("map.movement.switchToWalk")
				: t("map.movement.switchToFly"),
			active: isFlying,
		});
	}
	if (permissions.isGm) {
		items.push({
			action: "hidden",
			label: token.hidden ? t("map.fastHud.showToken") : t("map.fastHud.hideToken"),
			active: token.hidden,
		});
	}
	if (canOpenSheet(character, permissions.isGm)) {
		items.push({ action: "sheet", label: t("map.hud.openSheet") });
	}
	if (permissions.isGm || canRotate) {
		items.push({ action: "properties", label: t("map.fastHud.ringProperties") });
	}
	if (permissions.isGm && items.length < 8) {
		items.push({ action: "senses", label: t("map.hud.senses") });
	}
	if (permissions.canDelete("tokens", token)) {
		items.push({ action: "delete", label: t("map.hud.delete"), danger: true });
	}

	function select(action: RingAction) {
		onClose();
		switch (action) {
			case "target":
				if (!session.engine.isDestroyed) {
					session.engine.toggleTarget(token.id);
				}
				break;
			case "status":
				onStatus(token.id);
				break;
			case "hp":
				if (character) onEditState(token.id, character.characterId);
				break;
			case "combat":
				onOpenTurnTracker();
				break;
			case "rotate":
				void updateTokens(session, [token], {
					rotation: (((token.rotation + 45) % 360) + 360) % 360,
				});
				break;
			case "movement":
				void updateTokens(session, [token], {
					movementMode: isFlying ? "walk" : "fly",
				});
				break;
			case "hidden":
				void updateTokens(session, [token], { hidden: !token.hidden });
				break;
			case "sheet":
				if (character) onOpenSheet(token.id, character.characterId);
				break;
			case "properties":
				onOpenProperties(token.id);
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

function TurnTrackerOverlay({
	useDrawer,
	onClose,
}: {
	useDrawer: boolean;
	onClose: () => void;
}) {
	if (useDrawer) {
		return (
			<Drawer
				open
				onOpenChange={(open) => {
					if (!open) onClose();
				}}
			>
				<DrawerContent>
					<DrawerHeader>
						<DrawerTitle>{t("turnTracker.title")}</DrawerTitle>
						<DrawerDescription>
							{t("map.fastHud.turnTrackerDescription")}
						</DrawerDescription>
					</DrawerHeader>
					<div className="max-h-[70dvh] overflow-y-auto px-4 pb-6">
						<TurnTrackerPanel onFocusToken={onClose} />
					</div>
				</DrawerContent>
			</Drawer>
		);
	}
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
		>
			<DialogContent className="max-h-[82dvh] max-w-md overflow-y-auto">
				<DialogHeader>
					<DialogTitle>{t("turnTracker.title")}</DialogTitle>
					<DialogDescription>
						{t("map.fastHud.turnTrackerDescription")}
					</DialogDescription>
				</DialogHeader>
				<TurnTrackerPanel onFocusToken={onClose} />
			</DialogContent>
		</Dialog>
	);
}

function DeleteConfirm({
	session,
	tokens,
	onClose,
}: {
	session: MapSession;
	tokens: readonly TokenDoc[];
	onClose: () => void;
}) {
	const first = tokens[0];
	const hasInstance = tokens.some((token) => !token.linked && token.characterId !== null);
	return (
		<ConfirmDialog
			open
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
				onClose();
				void deleteTokens(session, tokens.map((token) => token.id));
			}}
		/>
	);
}

function StatusDrawer({
	session,
	token,
	onClose,
}: {
	session: MapSession;
	token: TokenDoc;
	onClose: () => void;
}) {
	const { rule, state } = useTokenContext(token);
	return (
		<Drawer
			open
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
						{nameplateText(token.name) ?? t("map.token.unnamed")}
					</DrawerDescription>
				</DrawerHeader>
				<div className="px-4 pb-6">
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
				</div>
			</DrawerContent>
		</Drawer>
	);
}
