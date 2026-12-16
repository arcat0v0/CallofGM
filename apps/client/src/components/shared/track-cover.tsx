import { AudioWaveform, Music2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { mediaUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

export type TrackCoverLike = {
	coverAssetId?: string | null;
	coverUrl?: string | null;
};

export type TrackCoverSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASSES: Record<TrackCoverSize, string> = {
	xs: "size-6",
	sm: "size-7",
	md: "size-10",
	lg: "size-14",
};

const RADIUS_CLASSES: Record<TrackCoverSize, string> = {
	xs: "rounded-xs",
	sm: "rounded-sm",
	md: "rounded-sm",
	lg: "rounded-lg",
};

const ICON_SIZE_CLASSES: Record<TrackCoverSize, string> = {
	xs: "size-3.5",
	sm: "size-3.5",
	md: "size-4",
	lg: "size-6",
};

export function getTrackCover(track: unknown): {
	coverAssetId: string | null;
	coverUrl: string | null;
} {
	if (!track || typeof track !== "object") {
		return { coverAssetId: null, coverUrl: null };
	}
	const candidate = track as TrackCoverLike;
	const coverAssetId =
		typeof candidate.coverAssetId === "string" && candidate.coverAssetId.trim()
			? candidate.coverAssetId.trim()
			: null;
	const coverUrl =
		typeof candidate.coverUrl === "string" && candidate.coverUrl.trim()
			? candidate.coverUrl.trim()
			: null;
	return { coverAssetId, coverUrl };
}

export function resolveTrackCoverSrc(
	track?: TrackCoverLike | null,
): string | null {
	if (!track) return null;
	const { coverAssetId, coverUrl } = getTrackCover(track);
	const assetSrc = mediaUrl(coverAssetId);
	if (assetSrc) return assetSrc;
	return coverUrl;
}

export interface TrackCoverProps {
	coverUrl?: string | null;
	coverAssetId?: string | null;
	alt?: string;
	size?: TrackCoverSize;
	shape?: "rounded" | "circle";
	playing?: boolean;
	fallbackIcon?: ReactNode;
	overlay?: ReactNode;
	className?: string;
}

export function TrackCover({
	coverUrl,
	coverAssetId,
	alt = "",
	size = "md",
	shape = "rounded",
	playing = false,
	fallbackIcon,
	overlay,
	className,
}: TrackCoverProps) {
	const src = resolveTrackCoverSrc({ coverAssetId, coverUrl });
	const [failedSrc, setFailedSrc] = useState<string | null>(null);
	const showImage = Boolean(src) && failedSrc !== src;
	const radiusClass =
		shape === "circle" ? "rounded-full" : RADIUS_CLASSES[size];

	return (
		<span
			data-slot="track-cover"
			data-has-image={showImage ? "true" : "false"}
			data-playing={playing ? "true" : undefined}
			aria-hidden={alt ? undefined : true}
			className={cn(
				"relative grid shrink-0 place-items-center overflow-hidden bg-md-surface-container-highest text-md-on-surface-variant ring-1 ring-inset transition-colors",
				playing ? "ring-md-primary/45" : "ring-md-outline-variant/45",
				SIZE_CLASSES[size],
				radiusClass,
				className,
			)}
		>
			{showImage && src ? (
				<img
					src={src}
					alt={alt}
					referrerPolicy="no-referrer"
					loading="lazy"
					decoding="async"
					draggable={false}
					onError={() => setFailedSrc(src)}
					className="size-full object-cover"
				/>
			) : fallbackIcon ? (
				fallbackIcon
			) : playing ? (
				<AudioWaveform
					className={cn(
						ICON_SIZE_CLASSES[size],
						"text-accent motion-safe:animate-pulse",
					)}
					aria-hidden="true"
				/>
			) : (
				<Music2 className={ICON_SIZE_CLASSES[size]} aria-hidden="true" />
			)}
			{showImage && playing && !overlay && (size === "lg" || size === "md") ? (
				<span
					aria-hidden="true"
					className={cn(
						"pointer-events-none absolute right-1 bottom-1 grid place-items-center rounded-full bg-md-surface-container-lowest/80 text-accent backdrop-blur-xs",
						size === "lg" ? "size-5" : "size-4",
					)}
				>
					<AudioWaveform
						className={cn(
							"motion-safe:animate-pulse",
							size === "lg" ? "size-3" : "size-2.5",
						)}
					/>
				</span>
			) : null}
			{overlay}
		</span>
	);
}
