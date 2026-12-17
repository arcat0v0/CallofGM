import {
	BookOpen,
	Crosshair,
	EyeOff,
	Feather,
	HeartPulse,
	Lamp,
	RotateCw,
	SlidersHorizontal,
	Sparkles,
	Swords,
	Trash2,
} from "lucide-react";
import { useEffect } from "react";
import { IconButton } from "@/components/ui/icon-button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { Size } from "./hud-position";
import { clampRingCenter, ringPositions } from "./hud-position";

export type RingAction =
	| "target"
	| "status"
	| "hp"
	| "combat"
	| "rotate"
	| "movement"
	| "hidden"
	| "properties"
	| "delete"
	| "sheet"
	| "senses";

export interface RingItem {
	action: RingAction;
	label: string;
	active?: boolean;
	danger?: boolean;
}

const ICONS = {
	target: Crosshair,
	status: Sparkles,
	hp: HeartPulse,
	combat: Swords,
	rotate: RotateCw,
	movement: Feather,
	hidden: EyeOff,
	properties: SlidersHorizontal,
	delete: Trash2,
	sheet: BookOpen,
	senses: Lamp,
} as const;

const RING_RADIUS = 76;
const BUTTON_SIZE = 56;

function ringRadiusForCount(count: number): number {
	if (count <= 7) {
		return RING_RADIUS;
	}
	return Math.min(96, Math.ceil((count * (BUTTON_SIZE + 8)) / (Math.PI * 2)));
}

/**
 * 触屏长按 token 后的环形菜单：按钮绕按压点排成一圈（从正上方顺时针）。
 * 点击空白或按 Esc 关闭；位置夹进画布，保证整圈都能点到。
 */
export function TokenRingMenu({
	center,
	container,
	items,
	onSelect,
	onClose,
}: {
	/** 按压点（画布内的屏幕坐标） */
	center: { x: number; y: number };
	container: Size;
	items: readonly RingItem[];
	onSelect: (action: RingAction) => void;
	onClose: () => void;
}) {
	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (event.key === "Escape") {
				onClose();
			}
		}
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [onClose]);

	const radius = ringRadiusForCount(items.length);
	const scrimDiameter = (radius + BUTTON_SIZE / 2 + 18) * 2;
	const origin = clampRingCenter(center, radius, BUTTON_SIZE, container);
	const positions = ringPositions(items.length, radius);

	return (
		<div
			role="menu"
			aria-label={t("map.ring.label")}
			data-slot="token-ring-menu"
			className="pointer-events-auto absolute inset-0 z-20"
			onPointerDown={(event) => {
				// 点到空白处（不是按钮）就关闭，并阻止手势继续传给下面的画布
				if (event.target === event.currentTarget) {
					event.stopPropagation();
					onClose();
				}
			}}
		>
			<span
				aria-hidden
				style={{
					left: origin.x,
					top: origin.y,
					width: scrimDiameter,
					height: scrimDiameter,
				}}
				className="bg-md-scrim/40 absolute -translate-x-1/2 -translate-y-1/2 rounded-full"
			/>
			{items.map((item, index) => {
				const Icon = ICONS[item.action];
				const offset = positions[index];
				if (!offset) {
					return null;
				}
				return (
					<span
						key={item.action}
						style={{ left: origin.x + offset.x, top: origin.y + offset.y }}
						className="absolute -translate-x-1/2 -translate-y-1/2"
					>
						<IconButton
							role="menuitem"
							size="md"
							variant={item.danger ? "dangerSoft" : "tonal"}
							selected={item.active}
							aria-label={item.label}
							title={item.label}
							className={cn(
								"shadow-card",
								item.active && item.action === "target" && "bg-map-target text-md-on-error",
								item.active && item.action === "hidden" && "bg-warning-soft text-warning-soft-foreground",
							)}
							onClick={() => onSelect(item.action)}
						>
							<Icon />
						</IconButton>
					</span>
				);
			})}
		</div>
	);
}
