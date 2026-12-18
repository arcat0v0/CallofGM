import {
	ArrowDown,
	ArrowUp,
	ImagePlus,
	Images,
	Loader2,
	Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import { mediaVariantUrl } from "@/lib/api";
import { errorText } from "@/lib/errors";
import type { MapSession } from "../map-session";
import {
	ButtonRow,
	IslandPopoverContent,
	PanelShell,
	SliderRow,
	ToggleRow,
} from "../scene-tools/panel-parts";
import {
	useCollectionVersion,
	useObservable,
} from "../scene-tools/use-observable";
import {
	collectSceneAssets,
	placeTileFromAsset,
	placeTileFromFile,
} from "./tile-actions";

type Layer = "below" | "overhead";

/** 贴图选项（仅 GM）：上传 / 复用素材、层级与屋顶、显隐与吸附；选中贴图时这里的开关直接作用于它 */
export function TilePanel({
	session,
	onBack,
}: {
	session: MapSession;
	onBack: () => void;
}) {
	const settings = useObservable(session.sceneTools.tile);
	const version = useCollectionVersion(session, "tiles", "tokens");
	const { store } = session;
	const fileInput = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);

	const selected =
		settings.selectedId === null
			? undefined
			: store.getDoc("tiles", settings.selectedId);
	const view = selected ?? {
		layer: settings.layer,
		roof: settings.roof,
		occlusionAlpha: settings.occlusionAlpha,
		hidden: settings.hidden,
		z: 0,
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: version 代表贴图 / token 文档有更新
	const reusable = useMemo(
		() => collectSceneAssets(store.getDocs("tiles"), store.getDocs("tokens")),
		[store, version],
	);

	function report(error: unknown) {
		toast.error(errorText(error, "map.tile.failed"));
	}

	/** 有选中贴图时改它，否则改「下一张新贴图」的默认值 */
	function apply(
		patch: Partial<{
			layer: Layer;
			roof: boolean;
			occlusionAlpha: number;
			hidden: boolean;
			z: number;
		}>,
	) {
		if (selected) {
			store.update("tiles", [{ id: selected.id, ...patch }]).catch(report);
			return;
		}
		const { z: _z, ...rest } = patch;
		settings.update(rest);
	}

	async function place(task: () => Promise<unknown>) {
		setBusy(true);
		try {
			await task();
		} catch (error) {
			report(error);
		} finally {
			setBusy(false);
		}
	}

	return (
		<PanelShell
			title={t("map.tile.title")}
			label={t("map.tile.title")}
			onBack={onBack}
		>
			<ButtonRow>
				<input
					ref={fileInput}
					type="file"
					accept="image/png,image/jpeg,image/webp,image/gif"
					className="sr-only"
					tabIndex={-1}
					aria-label={t("map.tile.upload")}
					onChange={(event) => {
						const file = event.target.files?.[0];
						event.target.value = "";
						if (file) {
							void place(() => placeTileFromFile(session, file));
						}
					}}
				/>
				<Button
					type="button"
					variant="primary"
					size="sm"
					disabled={busy}
					onClick={() => fileInput.current?.click()}
				>
					{busy ? <Loader2 className="animate-spin" /> : <ImagePlus />}
					{t("map.tile.upload")}
				</Button>
				<Popover>
					<PopoverTrigger asChild>
						<Button type="button" variant="tonal" size="sm" disabled={busy || reusable.length === 0}>
							<Images />
							{t("map.tile.reuse")}
						</Button>
					</PopoverTrigger>
					<IslandPopoverContent
						align="start"
						className="flex w-72 max-w-[calc(100vw-24px)] flex-col gap-2"
					>
						<p className="text-md-on-surface-variant text-label-small">
							{t("map.tile.reuseHint")}
						</p>
						<div className="grid max-h-60 grid-cols-4 gap-2 overflow-y-auto">
							{reusable.map((assetId) => (
								<button
									key={assetId}
									type="button"
									aria-label={t("map.tile.reuseItem")}
									className="bg-md-surface-container aspect-square overflow-hidden rounded-lg border border-md-outline-variant outline-none transition-colors hover:border-md-primary focus-visible:ring-4 focus-visible:ring-focus-ring/50"
									onClick={() => void place(() => placeTileFromAsset(session, assetId))}
								>
									<img
										src={mediaVariantUrl(assetId, "thumb")}
										alt=""
										loading="lazy"
										className="size-full object-contain"
									/>
								</button>
							))}
						</div>
					</IslandPopoverContent>
				</Popover>
			</ButtonRow>

			<div className="flex flex-col gap-1.5">
				<span className="text-label-medium text-md-on-surface-variant">
					{t("map.tile.layer")}
				</span>
				<SegmentedControl<Layer>
					aria-label={t("map.tile.layer")}
					value={view.layer}
					options={[
						{ value: "below", label: t("map.tile.layerBelow") },
						{ value: "overhead", label: t("map.tile.layerOverhead") },
					]}
					onValueChange={(layer) =>
						apply({ layer, ...(layer === "below" ? { roof: false } : {}) })
					}
				/>
			</div>

			{view.layer === "overhead" ? (
				<>
					<ToggleRow
						label={t("map.tile.roof")}
						description={t("map.tile.roofHint")}
						checked={view.roof}
						onCheckedChange={(roof) => apply({ roof })}
					/>
					{view.roof ? (
						<SliderRow
							label={t("map.tile.occlusion")}
							min={0}
							max={1}
							step={0.05}
							value={view.occlusionAlpha}
							format={(value) => `${Math.round(value * 100)}%`}
							onValueChange={(occlusionAlpha) => apply({ occlusionAlpha })}
						/>
					) : null}
				</>
			) : null}

			<ToggleRow
				label={t("map.tile.hidden")}
				checked={view.hidden}
				onCheckedChange={(hidden) => apply({ hidden })}
			/>
			<ToggleRow
				label={t("map.tile.snap")}
				description={t("map.tile.snapHint")}
				checked={settings.snap}
				onCheckedChange={(snap) => settings.update({ snap })}
			/>
			<div className="flex flex-col gap-1.5">
				<span className="text-label-medium text-md-on-surface-variant">
					{t("map.tile.roofView")}
				</span>
				<SegmentedControl<"full" | "semi">
					aria-label={t("map.tile.roofView")}
					value={settings.roofView}
					options={[
						{ value: "full", label: t("map.tile.roofViewFull") },
						{ value: "semi", label: t("map.tile.roofViewSemi") },
					]}
					onValueChange={(roofView) => settings.update({ roofView })}
				/>
			</div>

			{selected ? (
				<ButtonRow>
					<Button
						type="button"
						variant="tonal"
						size="sm"
						onClick={() => apply({ z: selected.z + 1 })}
					>
						<ArrowUp />
						{t("map.tile.forward")}
					</Button>
					<Button
						type="button"
						variant="tonal"
						size="sm"
						onClick={() => apply({ z: selected.z - 1 })}
					>
						<ArrowDown />
						{t("map.tile.backward")}
					</Button>
					<Button
						type="button"
						variant="tonal"
						size="sm"
						onClick={() => {
							settings.update({ selectedId: null });
							store.remove("tiles", [selected.id]).catch(report);
						}}
					>
						<Trash2 />
						{t("map.tile.delete")}
					</Button>
				</ButtonRow>
			) : (
				<p className="text-md-on-surface-variant text-label-small">
					{t("map.tile.hint")}
				</p>
			)}
		</PanelShell>
	);
}
