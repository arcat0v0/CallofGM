import type { ComponentType, ReactNode } from "react";
import type { SessionPhase, SessionStatus } from "@cogm/shared";

export const THEME_SLOT_NAMES = [
  "join.layout",
  "join.header",
  "join.seat-card",
  "play.layout",
  "play.stage",
  "play.scene-info",
  "play.dialogue",
  "play.chat-panel",
  "play.chat-message",
  "play.history",
  "gm-console.layout",
  "gm-console.stage",
  "gm-admin.shell",
  "gm-admin.nav",
] as const;

export type ThemeSlotName = (typeof THEME_SLOT_NAMES)[number];

export type PlayViewport = "desktop" | "landscape" | "portrait";

export type ChatMessageView = {
  id: string;
  sortKey?: number;
  characterId?: string;
  speakerName: string;
  speakerRoleLabel: string;
  expressionLabel?: string | null;
  avatarInitials: string;
  avatarBg: string;
  avatarFg: string;
  time: string;
  body: string;
  tone: "ic" | "ooc";
  isSystem: boolean;
  self: boolean;
  continued: boolean;
  showRoleBadge: boolean;
  hidden?: boolean;
  gmVisible?: boolean;
  outcome?: "success" | "failure";
  activityType?: string;
  sealedActivityType?: string;
  roll?: ChatRollView;
  check?: ChatCheckView;
  phase?: ChatPhaseView;
  pending?: boolean;
  rejected?: boolean;
  rejectionReason?: string | null;
  eventId?: number;
  anchorable?: boolean;
};

export type ChatRollView = {
  expression: string;
  total: number | null;
  resultText?: string;
  dice: number[];
  modifier?: number;
  detail?: string;
  comment?: string;
};

export type ChatCheckOutcome =
  | "success"
  | "failure"
  | "critical"
  | "fumble";

export type ChatCheckSanView = {
  before: number;
  after: number;
  loss: number;
};

export type ChatCheckView = {
  skill: string;
  skillKey?: string;
  characterId?: string;
  baseTarget?: number;
  skillNote?: string;
  roll: number;
  target: number;
  difficulty: string;
  difficultyKey?: "regular" | "hard" | "extreme";
  outcomeKey?: string;
  outcome: ChatCheckOutcome;
  label: string;
  san?: ChatCheckSanView;
  luckSpent?: number;
  originalRoll?: number;
  luckBefore?: number;
  luckAfter?: number;
  pushed?: boolean;
};

export type ChatPhaseView = {
  label: string;
};

export type JoinSeatView = {
  id: string;
  name: string;
  detail: string;
  initial?: string;
  kind: "character" | "spectator";
  claimed: boolean;
};

export type JoinLayoutCtx = {
  nodes: {
    header: ReactNode;
    notice: ReactNode;
    seats: ReactNode;
    spectator: ReactNode;
    action: ReactNode;
  };
  view: {
    sessionId: string;
    status: SessionStatus | null;
    moduleName: string | null;
    sessionName: string | null;
    loading: boolean;
    joining: boolean;
    selectedName: string | null;
    ended: boolean;
    loadError: string | null;
  };
  actions: {
    join: () => void;
  };
};

export type JoinHeaderCtx = {
  status: SessionStatus | null;
  moduleName: string | null;
  sessionName: string | null;
  loading: boolean;
  ended: boolean;
  loadError: string | null;
};

export type JoinSeatCardCtx = {
  seat: JoinSeatView;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  variant: "card" | "row";
  className?: string;
};

export type PlayLayoutCtx = {
  viewport: PlayViewport;
  nodes: {
    stage: ReactNode;
    chat: ReactNode;
    composer: ReactNode;
    dock?: ReactNode;
    overlays: ReactNode;
    connection: ReactNode;
  };
  view: {
    sessionId: string;
    status: SessionStatus | null;
    phase: SessionPhase | null;
    landscapeChatOpen: boolean;
    chatOpen?: boolean;
    /**
     * 当前场景是地图场景（`stage` 节点是铺满的战斗地图而不是舞台）。可选且向后兼容：
     * 不认识它的主题布局照常摆放 `stage`。
     * 地图的版面由布局经 CSS 变量 `--map-stage-inset`（padding 简写，如 `1rem 25rem 1rem 1rem`）
     * 声明地图四周要避开的区域；缺省为 0，地图铺满 `stage` 节点所在的区域。
     */
    mapMode?: boolean;
  };
  actions: {
    setLandscapeChatOpen: (open: boolean) => void;
    setChatOpen?: (open: boolean) => void;
  };
};

export type PlayStageView = {
  sceneName: string;
  sceneBgUrl: string | null;
  status: SessionStatus | null;
  phase: SessionPhase | null;
  hasDialogue: boolean;
};

export type PlayStageCtx = {
  viewport: PlayViewport;
  view: PlayStageView;
  nodes: {
    sceneInfo: ReactNode;
    portrait: ReactNode;
    dialogue: ReactNode;
    audio: ReactNode;
  };
};

export type PlaySceneInfoCtx = {
  variant: PlayViewport;
};

export type PlayDialogueCtx = {
  messageId: string;
  speaker: string;
  roleLabel?: string;
  expressionLabel?: string | null;
  text: string;
  size: "md" | "sm";
};

export type PlayChatPanelCtx = {
  sessionId: string;
  variant: PlayViewport;
  compact: boolean;
  messages: ChatMessageView[];
  selfName: string;
  onCollapse?: () => void;
  onOpenHistory?: () => void;
};

export type PlayChatMessageCtx = {
  message: ChatMessageView;
  variant: PlayViewport;
};

export type PlayHistoryCtx = {
  open: boolean;
  onClose: () => void;
  messages: ChatMessageView[];
  selfName: string;
  hasOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
};

export type GmConsoleLayoutCtx = {
  nodes: {
    topbar?: ReactNode;
    controls: ReactNode;
    stage: ReactNode;
    chat: ReactNode;
    dock?: ReactNode;
    overlays: ReactNode;
    connection: ReactNode;
    endedBanner: ReactNode;
  };
  view: {
    sessionId: string;
    status: SessionStatus | null;
    /** 当前场景是地图场景；语义同 `PlayLayoutCtx.view.mapMode`（可选，向后兼容） */
    mapMode?: boolean;
  };
};

export type GmConsoleStageCtx = {
  view: PlayStageView;
  nodes: {
    sceneInfo: ReactNode;
    portrait: ReactNode;
    dialogue: ReactNode;
    audio: ReactNode;
  };
};

export type GmAdminNavItem = {
  key: string;
  label: string;
  to: string;
  active: boolean;
  icon: ComponentType<{ className?: string }>;
};

export type GmAdminNavCtx = {
  items: GmAdminNavItem[];
  onNavigate: (to: string) => void;
  onLogout: () => void;
  /** 核心渲染的用户菜单（头像触发，含配色切换）；主题应放在导航的账号区，缺省时省略即可。 */
  accountMenu?: ReactNode;
};

export type GmAdminShellCtx = {
  nodes: {
    nav: ReactNode;
    content: ReactNode;
  };
  view: {
    active: string | null;
  };
};

export interface ThemeSlotCtxMap {
  "join.layout": JoinLayoutCtx;
  "join.header": JoinHeaderCtx;
  "join.seat-card": JoinSeatCardCtx;
  "play.layout": PlayLayoutCtx;
  "play.stage": PlayStageCtx;
  "play.scene-info": PlaySceneInfoCtx;
  "play.dialogue": PlayDialogueCtx;
  "play.chat-panel": PlayChatPanelCtx;
  "play.chat-message": PlayChatMessageCtx;
  "play.history": PlayHistoryCtx;
  "gm-console.layout": GmConsoleLayoutCtx;
  "gm-console.stage": GmConsoleStageCtx;
  "gm-admin.shell": GmAdminShellCtx;
  "gm-admin.nav": GmAdminNavCtx;
}

export type ThemeSlotComponent<K extends ThemeSlotName> = ComponentType<ThemeSlotCtxMap[K]>;

export type ThemeSlots = {
  [K in ThemeSlotName]?: ThemeSlotComponent<K>;
};

export type ThemeMessages = Record<string, Record<string, string>>;

export type ThemeDefinition = {
  slots: ThemeSlots;
  messages?: ThemeMessages;
};

export function defineTheme(theme: ThemeDefinition): ThemeDefinition {
  return theme;
}

type RuntimeSdk = {
  cn: (...inputs: unknown[]) => string;
  t: (key: string, vars?: Record<string, string | number>) => string;
  assetUrl: (path: string) => string;
  navigate: (to: string) => void;
  useLocale: () => string;
};

function runtime(): RuntimeSdk {
  return (globalThis as { __COGM_THEME_SDK__?: RuntimeSdk }).__COGM_THEME_SDK__ as RuntimeSdk;
}

export function cn(...inputs: unknown[]): string {
  return runtime().cn(...inputs);
}

export function t(key: string, vars?: Record<string, string | number>): string {
  return runtime().t(key, vars);
}

export function assetUrl(path: string): string {
  return runtime().assetUrl(path);
}

export function navigate(to: string): void {
  runtime().navigate(to);
}

export function useLocale(): string {
  return runtime().useLocale();
}

export type { SessionPhase, SessionStatus, ReactNode };
export type { ThemeManifest, ThemeId, ThemeVersion } from "@cogm/shared";
export { THEME_API_VERSION } from "@cogm/shared";
