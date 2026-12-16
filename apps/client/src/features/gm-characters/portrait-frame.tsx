import { useState } from "react";
import { cn } from "@/lib/utils";
import { monogramOf } from "./library-model";

const monogramTones = [
	"bg-md-tertiary-container text-md-on-tertiary-container",
	"bg-accent-soft text-accent-soft-foreground",
	"bg-segment text-segment-foreground",
	"bg-seat-sky/25 text-foreground",
	"bg-seat-coral/25 text-foreground",
	"bg-seat-honey/25 text-foreground",
];

function monogramTone(name: string) {
	let hash = 0;
	for (const character of name) {
		hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
	}
	return monogramTones[hash % monogramTones.length];
}

/** 人物缩略图与详情共用拱形画框，未上传立绘或图片不可用时回退到姓名首字。 */
export function PortraitFrame({
	name,
	src,
	size = "thumb",
	className,
}: {
	name: string;
	src: string | null | undefined;
	size?: "thumb" | "card" | "tile" | "hero";
	className?: string;
}) {
	const [failedSrc, setFailedSrc] = useState<string>();
	const showImage = src && src !== failedSrc;
	return (
		<span
			className={cn(
				"relative isolate flex shrink-0 items-center justify-center overflow-hidden",
				showImage ? "bg-md-surface-container-high" : monogramTone(name),
				!showImage && "ring-1 ring-inset ring-current/15",
				size === "thumb" &&
					"size-11 rounded-t-arch rounded-b-xs text-title-medium-emph",
				size === "card" && "h-24 w-[4.5rem] rounded-sm text-headline-small",
				size === "tile" &&
					"aspect-[3/4] w-full rounded-sm text-headline-medium",
				size === "hero" &&
					"aspect-[12/11] w-full rounded-t-arch rounded-b-lg-inc text-display-large-emph",
				className,
			)}
		>
			{showImage ? (
				<img
					src={src}
					alt=""
					loading="lazy"
					decoding="async"
					onError={() => setFailedSrc(src)}
					className={cn(
						"size-full object-cover",
						size === "hero" ? "object-[50%_18%]" : "object-top",
					)}
				/>
			) : (
				<span aria-hidden className="select-none">
					{monogramOf(name)}
				</span>
			)}
		</span>
	);
}
