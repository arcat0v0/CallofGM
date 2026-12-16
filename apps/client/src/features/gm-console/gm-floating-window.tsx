import type { LucideIcon } from "lucide-react";
import { LayoutGrid, Minus, RotateCcw, X } from "lucide-react";
import {
	createContext,
	type PointerEvent as ReactPointerEvent,
	type ReactNode,
	useContext,
	useEffect,
	useRef,
	useState,
} from "react";
import { createPortal } from "react-dom";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import {
	GM_FLOAT_MARGIN,
	GM_FLOAT_TOP_SAFE,
	type GmFloatingWindowId,
	useOptionalGmFloating,
} from "./gm-floating-layout";

const GmFloatingToolSlotContext = createContext<boolean>(false);

export function GmFloatingToolSlotProvider({
	value = true,
	children,
}: {
	value?: boolean;
	children: ReactNode;
}) {
	return (
		<GmFloatingToolSlotContext.Provider value={value}>
			{children}
		</GmFloatingToolSlotContext.Provider>
	);
}

export function useInFloatingToolSlot(): boolean {
	return useContext(GmFloatingToolSlotContext);
}

export type GmOrbDotTone = "danger" | "live" | "warning";

export interface GmFloatingWindowProps {
	id: GmFloatingWindowId;
	title: string;
	icon: LucideIcon;
	children: ReactNode;
	tier?: "core" | "tool";
	headerCount?: string | number;
	headerAlert?: string;
	headerExtra?: ReactNode;
	orbTooltipSub?: string;
	orbDot?: GmOrbDotTone;
	orbBadge?: number | string;
	orbBadgeTone?: GmOrbDotTone;
	orbSpinning?: boolean;
	resizable?: boolean;
	autoHeight?: boolean;
	onClose?: () => void;
	bodyClassName?: string;
	className?: string;
}

const ORB_DOT_CLASSES: Record<GmOrbDotTone, string> = {
	danger: "bg-md-error",
	live: "bg-md-primary",
	warning: "bg-md-warning",
};

const ORB_BADGE_CLASSES: Record<GmOrbDotTone, string> = {
	danger: "bg-md-error-container text-md-on-error-container border-md-error/45",
	warning:
		"bg-md-warning-container text-md-on-warning-container border-md-warning/50",
	live: "bg-md-primary-container text-md-on-primary-container border-md-primary/65",
};

export function GmFloatingWindow({
	id,
	title,
	icon: Icon,
	children,
	tier = "core",
	headerCount,
	headerAlert,
	headerExtra,
	orbTooltipSub,
	orbDot,
	orbBadge,
	orbBadgeTone = "live",
	orbSpinning = false,
	resizable = false,
	autoHeight = false,
	onClose,
	bodyClassName,
	className,
}: GmFloatingWindowProps) {
	const floating = useOptionalGmFloating();
	const [dragging, setDragging] = useState(false);
	const [resizing, setResizing] = useState(false);
	const dragCleanupRef = useRef<(() => void) | null>(null);

	useEffect(() => {
		return () => {
			dragCleanupRef.current?.();
		};
	}, []);

	// Outside GmFloatingProvider (e.g., standalone unit tests) or on mobile (< lg): render children inline.
	if (!floating || !floating.isDesktop || !floating.portalHost) {
		return <>{children}</>;
	}

	const win = floating.layout[id];
	const isFocused = floating.focusedId === id;
	const viewportWidth =
		typeof window !== "undefined" ? window.innerWidth : 1440;
	const tipOnLeft = win.orbX > viewportWidth / 2;

	function startWindowDrag(event: ReactPointerEvent<HTMLElement>) {
		if (!floating || event.button !== 0) return;
		const target = event.target;
		if (
			target instanceof HTMLElement &&
			target.closest("button, a, input, textarea, [role='button']")
		) {
			return;
		}
		event.preventDefault();
		floating.focusWindow(id);
		const startX = event.clientX;
		const startY = event.clientY;
		const originX = win.x;
		const originY = win.y;
		setDragging(true);

		const onMove = (moveEvent: PointerEvent) => {
			floating.moveWindow(
				id,
				originX + (moveEvent.clientX - startX),
				originY + (moveEvent.clientY - startY),
				!moveEvent.altKey,
			);
		};
		const onUp = () => {
			setDragging(false);
			floating.endDrag();
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			dragCleanupRef.current = null;
		};
		dragCleanupRef.current = onUp;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	}

	function startWindowResize(event: ReactPointerEvent<HTMLDivElement>) {
		if (!floating || event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		floating.focusWindow(id);
		const startX = event.clientX;
		const startY = event.clientY;
		const originW = win.w;
		const originH = win.h;
		setResizing(true);

		const onMove = (moveEvent: PointerEvent) => {
			floating.resizeWindow(
				id,
				originW + (moveEvent.clientX - startX),
				originH + (moveEvent.clientY - startY),
			);
		};
		const onUp = () => {
			setResizing(false);
			floating.endDrag();
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			dragCleanupRef.current = null;
		};
		dragCleanupRef.current = onUp;
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	}

	function startOrbPointer(event: ReactPointerEvent<HTMLButtonElement>) {
		if (!floating || event.button !== 0) return;
		floating.focusWindow(id);
		const startX = event.clientX;
		const startY = event.clientY;
		const originX = win.orbX;
		const originY = win.orbY;
		let moved = false;

		const onMove = (moveEvent: PointerEvent) => {
			const dx = moveEvent.clientX - startX;
			const dy = moveEvent.clientY - startY;
			if (!moved && Math.hypot(dx, dy) > 5) {
				moved = true;
			}
			if (!moved) return;
			floating.moveOrb(id, originX + dx, originY + dy);
		};
		const onUp = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
			dragCleanupRef.current = null;
			if (!moved) {
				floating.expandFromOrb(id);
			} else {
				floating.endDrag();
			}
		};
		dragCleanupRef.current = () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
	}

	const orbAriaLabel = orbTooltipSub
		? t("gm.workbench.floating.expandWithSummaryAria", {
				title,
				summary: orbTooltipSub,
			})
		: t("gm.workbench.floating.expandAria", { title });

	const content = win.collapsed ? (
		<button
			type="button"
			data-slot="gm-floating-orb"
			data-gm-orb={id}
			data-scheme-island="dark"
			data-animating={floating.animating ? "true" : undefined}
			aria-label={orbAriaLabel}
			onPointerDown={startOrbPointer}
			onClick={(event) => {
				if (event.detail === 0) floating.expandFromOrb(id);
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter" || event.key === " ") {
					event.preventDefault();
					floating.expandFromOrb(id);
				}
			}}
			style={{
				left: `${win.orbX}px`,
				top: `${win.orbY}px`,
				zIndex: win.zIndex,
			}}
			className="group pointer-events-auto grid cursor-grab place-items-center outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/60 active:cursor-grabbing"
		>
			{orbSpinning ? (
				<span data-slot="gm-orb-spin-arc" aria-hidden="true" />
			) : null}
			<Icon className="text-md-tertiary size-[18px]" aria-hidden="true" />
			{orbBadge !== undefined ? (
				<span
					data-slot="gm-orb-badge"
					aria-hidden="true"
					className={cn(
						"pointer-events-none absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full border px-0.5 text-label-small-emph leading-none tabular-nums",
						ORB_BADGE_CLASSES[orbBadgeTone],
					)}
				>
					{orbBadge}
				</span>
			) : orbDot ? (
				<span
					data-slot="gm-orb-dot"
					aria-hidden="true"
					className={ORB_DOT_CLASSES[orbDot]}
				/>
			) : null}
			<span
				aria-hidden="true"
				className={cn(
					"bg-md-surface-container-highest border-md-outline-variant/75 shadow-dropdown text-md-on-surface pointer-events-none absolute top-1/2 z-50 -translate-y-1/2 rounded-md border px-2.5 py-1 text-label-medium whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100",
					tipOnLeft ? "right-[calc(100%+12px)]" : "left-[calc(100%+12px)]",
				)}
			>
				{title}
				{orbTooltipSub ? (
					<span className="text-md-on-surface-variant ml-1.5 text-label-small">
						{orbTooltipSub}
					</span>
				) : null}
			</span>
		</button>
	) : (
		<section
			data-slot="gm-floating-window"
			data-gm-window={id}
			data-scheme-island="dark"
			data-tier={tier}
			data-focused={isFocused ? "true" : undefined}
			data-dragging={dragging || resizing ? "true" : undefined}
			data-animating={
				floating.animating && !dragging && !resizing ? "true" : undefined
			}
			aria-label={title}
			onPointerDown={() => floating.focusWindow(id)}
			style={{
				left: `${win.x}px`,
				top: `${win.y}px`,
				width: `${win.w}px`,
				height: autoHeight ? "auto" : `${win.h}px`,
				maxHeight: autoHeight
					? win.customPositioned
						? `calc(100dvh - ${GM_FLOAT_TOP_SAFE + GM_FLOAT_MARGIN}px)`
						: `${win.h}px`
					: undefined,
				zIndex: win.zIndex,
			}}
			className={cn(
				"pointer-events-auto fixed flex flex-col overflow-hidden rounded-[22px]",
				className,
			)}
		>
			<header
				data-gm-drag-handle={id}
				onPointerDown={startWindowDrag}
				className={cn(
					"flex h-[38px] shrink-0 cursor-grab items-center justify-between gap-2 border-b pr-2 pl-3 select-none active:cursor-grabbing",
					isFocused
						? "bg-md-secondary-container/30 border-md-secondary/25 text-md-secondary"
						: "bg-md-tertiary-container/15 border-md-outline-variant/50 text-md-tertiary",
				)}
			>
				<div className="flex min-w-0 items-center gap-2">
					<span
						aria-hidden="true"
						className="grid shrink-0 grid-cols-2 gap-[2.5px] opacity-35 transition-opacity duration-150 group-hover:opacity-90"
					>
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
						<span className="bg-md-on-surface-variant size-[2.5px] rounded-full" />
					</span>
					<Icon className="size-3.5 shrink-0" aria-hidden="true" />
					<h2 className="text-md-on-surface truncate font-sans text-label-large-emph text-[12.5px]">
						{title}
					</h2>
					{headerCount !== undefined ? (
						<span className="text-md-on-surface-variant shrink-0 font-mono text-label-small tabular-nums">
							· {headerCount}
						</span>
					) : null}
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					{headerAlert ? (
						<span className="bg-md-error-container/75 border-md-error/35 text-md-on-error-container rounded-full border px-2 py-0.5 text-label-small font-semibold">
							{headerAlert}
						</span>
					) : null}
					{headerExtra}
					<button
						type="button"
						data-gm-collapse={id}
						aria-label={t("gm.workbench.floating.collapseAria", { title })}
						title={t("gm.workbench.floating.collapseToOrb")}
						onClick={(event) => {
							event.stopPropagation();
							floating.collapseToOrb(id);
						}}
						className="bg-md-on-surface/[0.07] border-md-on-surface/[0.09] text-md-on-surface-variant hover:bg-md-on-surface/16 hover:text-md-on-surface relative grid size-7 place-items-center rounded-full border outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-focus-ring"
					>
						<Minus className="size-3.5" aria-hidden="true" />
					</button>
					{onClose ? (
						<button
							type="button"
							data-gm-close={id}
							aria-label={t("gm.workbench.floating.closeAria", { title })}
							title={t("common.close")}
							onClick={(event) => {
								event.stopPropagation();
								onClose();
							}}
							className="bg-md-on-surface/[0.07] border-md-on-surface/[0.09] text-md-on-surface-variant hover:bg-md-on-surface/16 hover:text-md-on-surface relative grid size-7 place-items-center rounded-full border outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-focus-ring"
						>
							<X className="size-3.5" aria-hidden="true" />
						</button>
					) : null}
				</div>
			</header>
			<div
				className={cn(
					"flex min-h-0 flex-1 flex-col overflow-hidden p-3",
					bodyClassName,
				)}
			>
				{children}
			</div>
			{resizable ? (
				<div
					role="separator"
					aria-orientation="vertical"
					aria-label={t("gm.workbench.floating.resizeAria", { title })}
					data-gm-resize={id}
					onPointerDown={startWindowResize}
					className="group/resize absolute right-1 bottom-1 z-10 size-4.5 cursor-nwse-resize opacity-35 transition-opacity duration-150 hover:opacity-100"
				>
					<span
						aria-hidden="true"
						className="border-md-on-surface-variant absolute right-1 bottom-1 size-2 rounded-br-[2px] border-r-[1.5px] border-b-[1.5px]"
					/>
				</div>
			) : null}
		</section>
	);

	return createPortal(content, floating.portalHost);
}

export function GmFloatingSnapGuides() {
	const floating = useOptionalGmFloating();
	if (!floating || !floating.isDesktop || !floating.portalHost) {
		return null;
	}
	return createPortal(
		<>
			<div
				data-slot="gm-snap-guide"
				data-active={floating.snapEdge === "left" ? "true" : undefined}
				aria-hidden="true"
				style={{
					top: `${GM_FLOAT_TOP_SAFE}px`,
					bottom: `${GM_FLOAT_MARGIN}px`,
					left: `${GM_FLOAT_MARGIN}px`,
				}}
			/>
			<div
				data-slot="gm-snap-guide"
				data-active={floating.snapEdge === "right" ? "true" : undefined}
				aria-hidden="true"
				style={{
					top: `${GM_FLOAT_TOP_SAFE}px`,
					bottom: `${GM_FLOAT_MARGIN}px`,
					right: `${GM_FLOAT_MARGIN}px`,
				}}
			/>
		</>,
		floating.portalHost,
	);
}

export function GmLayoutControls() {
	const floating = useOptionalGmFloating();
	if (!floating) {
		return null;
	}
	return (
		<div
			role="group"
			aria-label={t("gm.workbench.floating.layoutAria")}
			className="stage-glass border-md-outline-variant/60 shadow-card hidden h-10 shrink-0 items-center rounded-full border p-[3px] lg:inline-flex"
		>
			<button
				type="button"
				data-gm-toggle-all=""
				title={t("gm.workbench.floating.toggleAllTitle")}
				onClick={floating.toggleAllCore}
				className="text-md-on-surface-variant hover:bg-md-on-surface/10 hover:text-md-on-surface inline-flex h-8 items-center gap-1 rounded-full px-1.5 text-label-medium whitespace-nowrap outline-none transition-colors duration-standard-fast-effects ease-standard-fast-effects focus-visible:ring-2 focus-visible:ring-focus-ring"
			>
				<LayoutGrid className="size-3.5 shrink-0" aria-hidden="true" />
				<span>
					{floating.anyCoreOpen
						? t("gm.workbench.floating.collapseAll")
						: t("gm.workbench.floating.expandAll")}
				</span>
			</button>
			<span
				aria-hidden="true"
				className="bg-md-outline-variant/65 mx-0.5 h-4 w-px shrink-0"
			/>
			<button
				type="button"
				data-gm-reset-layout=""
				disabled={!floating.isDirty}
				aria-label={t("gm.workbench.floating.reset")}
				title={t("gm.workbench.floating.resetTitle")}
				onClick={floating.resetToDefault}
				className="text-md-on-surface-variant enabled:hover:bg-md-on-surface/10 enabled:hover:text-md-on-surface relative inline-flex size-8 items-center justify-center rounded-full outline-none transition-colors duration-standard-fast-effects ease-standard-fast-effects focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-65"
			>
				<RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
				{floating.isDirty ? (
					<span
						aria-hidden="true"
						className="bg-md-primary absolute right-0.5 top-0.5 size-1.5 rounded-full"
					/>
				) : null}
			</button>
		</div>
	);
}
