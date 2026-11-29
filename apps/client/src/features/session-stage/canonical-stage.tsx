import {
	createContext,
	type CSSProperties,
	type ReactNode,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { cn } from "@/lib/utils";

/** Canonical desktop 16:9 virtual stage resolution shared by player, GM console, and Stage Studio. */
export const CANONICAL_STAGE_WIDTH = 1440;
export const CANONICAL_STAGE_HEIGHT = 810;
export const CANONICAL_STAGE_ASPECT =
	CANONICAL_STAGE_WIDTH / CANONICAL_STAGE_HEIGHT;
/** Portrait safe-area floor offset (144px / 810px = 17.7778%), identical on scaled desktop and native-aspect mobile. */
export const CANONICAL_PORTRAIT_BOTTOM_PCT =
	(144 / CANONICAL_STAGE_HEIGHT) * 100;

export const StageFrameModeOverride = createContext<
	"scaled" | "aspect" | undefined
>(undefined);

export interface CanonicalStageMetrics {
	width: number;
	height: number;
	scale: number;
}

/**
 * Fits the canonical 16:9 stage inside an available box using strict `contain` scaling
 * so every client sees the exact same uncropped composition.
 */
export function fitCanonicalStage(
	availableWidth: number,
	availableHeight: number,
): CanonicalStageMetrics | null {
	if (
		!Number.isFinite(availableWidth) ||
		!Number.isFinite(availableHeight) ||
		availableWidth <= 0 ||
		availableHeight <= 0
	) {
		return null;
	}
	const scale = Math.min(
		availableWidth / CANONICAL_STAGE_WIDTH,
		availableHeight / CANONICAL_STAGE_HEIGHT,
	);
	if (!Number.isFinite(scale) || scale <= 0) {
		return null;
	}
	return {
		width: CANONICAL_STAGE_WIDTH * scale,
		height: CANONICAL_STAGE_HEIGHT * scale,
		scale,
	};
}

/**
 * Renders the canonical 16:9 stage box fitted via `contain` inside its available parent region.
 * - `mode="scaled"` (desktop player, GM console, Stage Studio desktop): renders children inside a
 *   fixed `1440×810` virtual stage and uniformly CSS-scales it so backdrop, portraits, HUD, and
 *   dialogue preserve pixel-identical proportions across every window size.
 * - `mode="aspect"` (mobile portrait / landscape): fits the exact 16:9 box without CSS-scaling
 *   typography so mobile UI stays crisp while backdrop + portraits remain 100% geometrically locked.
 */
export function CanonicalStageFrame({
	mode = "scaled",
	framed = true,
	className,
	frameClassName,
	children,
}: {
	mode?: "scaled" | "aspect";
	framed?: boolean;
	className?: string;
	frameClassName?: string;
	children: ReactNode;
}) {
	const measureRef = useRef<HTMLDivElement>(null);
	const [metrics, setMetrics] = useState<CanonicalStageMetrics | null>(null);

	useLayoutEffect(() => {
		const host = measureRef.current;
		if (!host) {
			return;
		}
		const update = () => {
			const next = fitCanonicalStage(host.clientWidth, host.clientHeight);
			setMetrics((prev) => {
				if (prev === next) return prev;
				if (!prev || !next) return next;
				if (
					Math.abs(prev.width - next.width) < 0.25 &&
					Math.abs(prev.height - next.height) < 0.25
				) {
					return prev;
				}
				return next;
			});
		};

		update();
		let observer: ResizeObserver | null = null;
		if (typeof ResizeObserver === "function") {
			observer = new ResizeObserver(update);
			observer.observe(host);
		}
		window.addEventListener("resize", update);
		return () => {
			window.removeEventListener("resize", update);
			observer?.disconnect();
		};
	}, []);

	const frameStyle: CSSProperties | undefined = metrics
		? { width: metrics.width, height: metrics.height }
		: undefined;

	const virtualStyle: CSSProperties | undefined =
		mode === "scaled" && metrics
			? {
					width: CANONICAL_STAGE_WIDTH,
					height: CANONICAL_STAGE_HEIGHT,
					transform: `scale(${metrics.scale})`,
					transformOrigin: "top left",
				}
			: undefined;

	return (
		<div className={cn("relative flex size-full min-h-0 min-w-0", className)}>
			<div
				ref={measureRef}
				className="relative flex size-full min-h-0 min-w-0 items-center justify-center"
			>
				<div
					data-canonical-stage=""
					data-canonical-mode={mode}
					style={frameStyle}
					className={cn(
						"bg-background relative shrink-0 overflow-hidden",
						!metrics && "aspect-video max-h-full w-full max-w-full",
						framed &&
							"border-md-outline-variant/35 rounded-lg border shadow-modal",
						frameClassName,
					)}
				>
					{mode === "scaled" ? (
						<div
							data-canonical-canvas=""
							style={virtualStyle}
							className={
								metrics
									? "absolute top-0 left-0 overflow-hidden"
									: "relative size-full overflow-hidden"
							}
						>
							{children}
						</div>
					) : (
						<div className="relative size-full overflow-hidden">{children}</div>
					)}
				</div>
			</div>
		</div>
	);
}
