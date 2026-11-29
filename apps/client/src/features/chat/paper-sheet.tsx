import type { CSSProperties, HTMLAttributes, Ref } from "react";
import { cn } from "@/lib/utils";

const PAPER_SURFACE: CSSProperties = {
	backgroundImage: [
		"radial-gradient(120px 60px at 88% 12%, color-mix(in srgb, var(--color-paper-stain) 14%, transparent), transparent 70%)",
		"radial-gradient(90px 90px at 8% 88%, color-mix(in srgb, var(--color-paper-stain) 10%, transparent), transparent 70%)",
		"repeating-linear-gradient(0deg, transparent 0 26px, color-mix(in srgb, var(--color-paper-ink) 4.5%, transparent) 26px 27px)",
		"linear-gradient(155deg, var(--color-paper), var(--color-paper-2))",
	].join(","),
	borderRadius: "3px 14px 4px 12px / 12px 3px 14px 4px",
};

function PaperSheet({
	children,
	className,
	style,
	ref,
	...rest
}: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
	return (
		<div
			ref={ref}
			{...rest}
			className={cn(
				"relative w-full min-w-0 overflow-hidden border border-paper-edge px-4 py-3.5 text-paper-ink shadow-paper",
				className,
			)}
			style={{ ...PAPER_SURFACE, ...style }}
		>
			<img
				src="/cthulhu/corner-ornament.svg"
				alt=""
				aria-hidden="true"
				className="pointer-events-none absolute left-1 top-1 size-8 opacity-30"
			/>
			{children}
		</div>
	);
}

export { PaperSheet };
