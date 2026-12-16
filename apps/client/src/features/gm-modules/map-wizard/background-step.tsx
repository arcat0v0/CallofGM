import {
	MAP_IMAGE_MIME_TYPES,
	MAP_VIDEO_MIME_TYPES,
	type MapMediaLayer,
	type SceneDto,
} from "@cogm/shared";
import { Check, Film, Grid2X2, ImagePlus, Images, Upload } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { UploadProgressBar } from "@/components/shared/upload-progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { mediaVariantUrl, type UploadProgress } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { assertMediaFileSize, uploadMediaAsset } from "@/lib/media-upload";
import { fileMediaKind, readBackgroundLayer } from "./media-source";
import {
	type BackgroundCandidate,
	collectBackgroundCandidates,
	validateBackground,
} from "./wizard-model";

const ACCEPT = [...MAP_IMAGE_MIME_TYPES, ...MAP_VIDEO_MIME_TYPES].join(",");

type Phase = "idle" | "uploading" | "reading";

/** 读不到尺寸时等用户手填的素材 */
interface PendingAsset {
	assetId: string;
	kind: "image" | "video";
}

function Thumbnail({
	layer,
	className,
}: {
	layer: Pick<MapMediaLayer, "assetId" | "kind"> | { assetId: string; kind: "image" | "video" | null };
	className?: string;
}) {
	return (
		<span
			className={cn(
				"bg-md-surface-container-lowest relative grid shrink-0 place-items-center overflow-hidden rounded-md",
				className,
			)}
		>
			{layer.kind === "video" ? (
				<Film className="text-md-on-surface-variant size-6" aria-hidden />
			) : (
				<img
					src={mediaVariantUrl(layer.assetId, "thumb")}
					alt=""
					loading="lazy"
					className="size-full object-cover"
				/>
			)}
		</span>
	);
}

/**
 * 步骤一：选择底图。上传（地图用途，图片或视频，显示上传进度）或复用模组里已有的素材；
 * 选定后自动读取像素尺寸（`/meta`，图片读不到时浏览器解码），读不到才让用户手填。
 */
export function BackgroundStep({
	scenes,
	background,
	onBackgroundChange,
	onBlankMap,
}: {
	scenes: readonly SceneDto[];
	background: MapMediaLayer | null;
	onBackgroundChange: (layer: MapMediaLayer | null) => void;
	onBlankMap?: () => void;
}) {
	const fileInput = useRef<HTMLInputElement>(null);
	const [phase, setPhase] = useState<Phase>("idle");
	const [progress, setProgress] = useState<UploadProgress | null>(null);
	const [fileName, setFileName] = useState("");
	const [pending, setPending] = useState<PendingAsset | null>(null);
	const [manual, setManual] = useState({ width: "", height: "" });
	const candidates = useMemo(() => collectBackgroundCandidates(scenes), [scenes]);
	const busy = phase !== "idle";

	async function adopt(
		assetId: string,
		options: { file?: File; knownKind?: "image" | "video" | null },
	) {
		setPhase("reading");
		setPending(null);
		try {
			const layer = await readBackgroundLayer(assetId, options);
			if (layer) {
				onBackgroundChange(layer);
				return;
			}
			onBackgroundChange(null);
			setManual({ width: "", height: "" });
			setPending({
				assetId,
				kind:
					options.knownKind ??
					(options.file ? fileMediaKind(options.file) : null) ??
					"image",
			});
		} finally {
			setPhase("idle");
		}
	}

	async function upload(file: File) {
		const kind = fileMediaKind(file);
		if (!kind) {
			toast.error(t("gm.module.mapWizard.background.unsupported"));
			return;
		}
		setFileName(file.name);
		setPhase("uploading");
		setProgress(null);
		try {
			assertMediaFileSize(file, "map");
			const assetId = await uploadMediaAsset(file, "map", { onProgress: setProgress });
			await adopt(assetId, { file, knownKind: kind });
		} catch (error) {
			setPhase("idle");
			toast.error(errorText(error, "gm.module.mapWizard.background.uploadFailed"));
		} finally {
			setProgress(null);
		}
	}

	function reuse(candidate: BackgroundCandidate) {
		if (busy) {
			return;
		}
		setFileName("");
		if (candidate.kind && candidate.size) {
			setPending(null);
			onBackgroundChange({
				assetId: candidate.assetId,
				kind: candidate.kind,
				...candidate.size,
			});
			return;
		}
		void adopt(candidate.assetId, { knownKind: candidate.kind }).catch((error) =>
			toast.error(errorText(error, "gm.module.mapWizard.background.readFailed")),
		);
	}

	function applyManual(next: { width: string; height: string }) {
		setManual(next);
		if (!pending) {
			return;
		}
		const layer: MapMediaLayer = {
			assetId: pending.assetId,
			kind: pending.kind,
			width: Number(next.width),
			height: Number(next.height),
		};
		onBackgroundChange(validateBackground(layer) === null ? layer : null);
	}

	return (
		<div className="flex flex-col gap-5">
			<section className="flex flex-col gap-2.5">
				<h3 className="text-title-small-emph">
					{t("gm.module.mapWizard.background.uploadTitle")}
				</h3>
				<p className="text-body-small text-md-on-surface-variant">
					{t("gm.module.mapWizard.background.uploadHint")}
				</p>
				<input
					ref={fileInput}
					type="file"
					accept={ACCEPT}
					className="sr-only"
					tabIndex={-1}
					aria-label={t("gm.module.mapWizard.background.fileAria")}
					onChange={(event) => {
						const file = event.target.files?.[0];
						event.target.value = "";
						if (file) {
							void upload(file);
						}
					}}
				/>
				<div className="flex flex-wrap items-center gap-3">
					<Button
						type="button"
						variant="primary"
						size="sm"
						disabled={busy}
						onClick={() => fileInput.current?.click()}
					>
						<Upload />
						{t("gm.module.mapWizard.background.choose")}
					</Button>
					{onBlankMap ? (
						<Button type="button" variant="tonal" size="sm" disabled={busy} onClick={onBlankMap}>
							<Grid2X2 />
							{t("gm.workbench.blankMap")}
						</Button>
					) : null}
					{fileName ? (
						<span className="text-body-small text-md-on-surface-variant min-w-0 truncate">
							{fileName}
						</span>
					) : null}
				</div>
				{phase === "uploading" ? <UploadProgressBar progress={progress} /> : null}
				{phase === "reading" ? (
					<p role="status" className="text-body-small text-md-on-surface-variant">
						{t("gm.module.mapWizard.background.reading")}
					</p>
				) : null}
			</section>

			{background ? (
				<section
					aria-label={t("gm.module.mapWizard.background.selected")}
					className="border-md-outline-variant/60 bg-md-surface-container-low flex items-center gap-3 rounded-lg border p-3"
				>
					<Thumbnail layer={background} className="size-16" />
					<div className="flex min-w-0 flex-1 flex-col gap-1">
						<span className="flex items-center gap-1.5 text-label-large-emph">
							<Check className="text-success size-4" aria-hidden />
							{t("gm.module.mapWizard.background.selected")}
						</span>
						<span className="text-body-small text-md-on-surface-variant tabular-nums">
							{t("gm.module.mapWizard.background.size", {
								width: background.width,
								height: background.height,
							})}
						</span>
					</div>
					<Badge variant="soft" size="sm">
						{t(`gm.module.mapWizard.background.kind.${background.kind}`)}
					</Badge>
				</section>
			) : null}

			{pending ? (
				<section className="border-md-outline-variant/60 flex flex-col gap-2.5 rounded-lg border p-3">
					<p className="text-body-small text-warning">
						{t("gm.module.mapWizard.background.manualHint")}
					</p>
					<div className="grid grid-cols-2 gap-3">
						{(["width", "height"] as const).map((field) => (
							<div key={field} className="flex flex-col gap-1.5">
								<Label htmlFor={`map-wizard-${field}`}>
									{t(`gm.module.mapWizard.background.${field}`)}
								</Label>
								<Input
									id={`map-wizard-${field}`}
									type="number"
									inputMode="numeric"
									min={1}
									max={32768}
									value={manual[field]}
									onChange={(event) =>
										applyManual({ ...manual, [field]: event.target.value })
									}
								/>
							</div>
						))}
					</div>
				</section>
			) : null}

			<section className="flex flex-col gap-2.5">
				<h3 className="text-title-small-emph">
					{t("gm.module.mapWizard.background.reuseTitle")}
				</h3>
				{candidates.length === 0 ? (
					<p className="text-body-small text-md-on-surface-variant flex items-center gap-2">
						<Images className="size-4 shrink-0" aria-hidden />
						{t("gm.module.mapWizard.background.reuseEmpty")}
					</p>
				) : (
					<ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
						{candidates.map((candidate) => {
							const selected = background?.assetId === candidate.assetId;
							return (
								<li key={candidate.assetId}>
									<button
										type="button"
										disabled={busy}
										aria-pressed={selected}
										aria-label={t("gm.module.mapWizard.background.reuseAria", {
											name: candidate.sceneName,
										})}
										onClick={() => reuse(candidate)}
										className={cn(
											"border-md-outline-variant/60 bg-md-surface-container-low hover:border-md-outline focus-visible:ring-focus-ring flex w-full flex-col gap-1.5 rounded-lg border p-2 text-left outline-none transition-colors focus-visible:ring-2 disabled:opacity-60",
											selected && "border-accent ring-accent ring-1",
										)}
									>
										<Thumbnail layer={candidate} className="aspect-video w-full" />
										<span className="text-label-medium min-w-0 truncate">
											{candidate.sceneName}
										</span>
									</button>
								</li>
							);
						})}
					</ul>
				)}
			</section>

			{!background && !pending && !busy ? (
				<p className="text-body-small text-md-on-surface-variant flex items-center gap-2">
					<ImagePlus className="size-4 shrink-0" aria-hidden />
					{t("gm.module.mapWizard.background.required")}
				</p>
			) : null}
		</div>
	);
}
