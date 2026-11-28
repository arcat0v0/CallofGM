import { ScrollText } from "lucide-react";
import { type ReactNode, useState } from "react";
import { HandoutMarkdown } from "@/components/shared/handout-markdown";
import { Badge } from "@/components/ui/badge";
import { t } from "@/i18n";
import { mediaUrl } from "@/lib/api";
import { cn } from "@/lib/utils";

type HandoutPreviewVariant = "compact" | "detail";

const IMAGE_CLASS: Record<HandoutPreviewVariant, string> = {
	compact: "max-h-48 object-contain",
	detail: "max-h-[50dvh] object-contain",
};

const CONTENT_CLASS: Record<HandoutPreviewVariant, string> = {
	compact: "text-body-medium",
	detail: "text-body-large",
};

function HandoutScopeBadge({
	isPublic,
	className,
}: {
	isPublic: boolean;
	className?: string;
}) {
	return (
		<Badge
			variant="soft"
			tone={isPublic ? "accent" : "warning"}
			size="sm"
			className={className}
		>
			{isPublic ? t("handout.public") : t("handout.secret")}
		</Badge>
	);
}

function HandoutPreview({
	title,
	content,
	imageAssetId,
	imageAlt,
	imageActions,
	variant = "compact",
	className,
}: {
	title: string;
	content: string;
	imageAssetId?: string | null;
	imageAlt?: string;
	imageActions?: ReactNode;
	variant?: HandoutPreviewVariant;
	className?: string;
}) {
	const image = mediaUrl(imageAssetId);
	const [failedImage, setFailedImage] = useState<string | null>(null);

	return (
		<div
			className={cn(
				"bg-md-surface-container border-md-outline-variant/50 flex flex-col gap-2 rounded-lg-inc border p-5",
				className,
			)}
		>
			<div className="flex items-center gap-2">
				<ScrollText className="text-md-on-surface-variant size-5 shrink-0" />
				<span className="text-md-on-surface min-w-0 flex-1 font-serif text-title-medium-emph">
					{title}
				</span>
			</div>
			{image ? (
				<div className="bg-md-surface-container-high relative w-full overflow-hidden rounded-xl">
					{failedImage === image ? (
						<p
							className="px-4 py-3 text-body-small text-md-on-surface-variant"
							role="status"
						>
							{t("handout.imageUnavailable")}
						</p>
					) : (
						<>
							<img
								src={image}
								alt={imageAlt ?? t("handout.imageAlt", { title })}
								className={cn("w-full", IMAGE_CLASS[variant])}
								onError={() => setFailedImage(image)}
							/>
							<div className="flex justify-end gap-2 p-2">
								{imageActions ?? (
									<a
										className="px-2 py-1 text-label-medium text-md-primary underline"
										href={image}
										target="_blank"
										rel="noopener noreferrer"
									>
										{t("handout.zoom")}
									</a>
								)}
							</div>
						</>
					)}
				</div>
			) : null}
			{content ? (
				<HandoutMarkdown content={content} className={CONTENT_CLASS[variant]} />
			) : null}
		</div>
	);
}

export { HandoutPreview, HandoutScopeBadge };
