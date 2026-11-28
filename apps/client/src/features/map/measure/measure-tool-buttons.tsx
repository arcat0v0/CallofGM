import { Ruler } from "lucide-react";
import { useState } from "react";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { ToolDockButton } from "@/components/shared/tool-dock";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { t } from "@/i18n";
import type { MapSession } from "../map-session";
import { TEMPLATE_SHAPES, type TemplateShape } from "./template-params";
import { TEMPLATE_SHAPE_ICONS } from "./template-shape-icons";
import { useTemplateSettings, useToolMode } from "./use-measure";

/**
 * 工具条里的测量入口：标尺开关，以及选形状后进入模板放置模式的模板按钮。
 * 任务 10 的 GM 工具栏 / 移动端抽屉可直接复用（只依赖 `MapSession`）。
 */
export function MeasureToolButtons({ session }: { session: MapSession }) {
	const mode = useToolMode(session);
	const { shape } = useTemplateSettings(session.measure.templates);
	const [open, setOpen] = useState(false);
	const ShapeIcon = TEMPLATE_SHAPE_ICONS[shape];

	return (
		<>
			<ToolDockButton
				icon={Ruler}
				label={t("map.measure.ruler")}
				title={t("map.measure.rulerHint")}
				showLabel={false}
				active={mode === "ruler"}
				onClick={() =>
					session.engine.setToolMode(mode === "ruler" ? "select" : "ruler")
				}
			/>
			<Popover open={open} onOpenChange={setOpen}>
				<PopoverTrigger asChild>
					<ToolDockButton
						icon={ShapeIcon}
						label={t("map.measure.template")}
						showLabel={false}
						active={mode === "template"}
					/>
				</PopoverTrigger>
				<PopoverContent align="start" className="w-auto p-2">
					<SegmentedControl<TemplateShape>
						aria-label={t("map.template.shape")}
						value={shape}
						options={TEMPLATE_SHAPES.map((value) => {
							const Icon = TEMPLATE_SHAPE_ICONS[value];
							return {
								value,
								label: (
									<span
										className="flex items-center gap-1"
										title={t(`map.template.shape.${value}`)}
									>
										<Icon className="size-4" />
										<span className="sr-only min-[420px]:not-sr-only">
											{t(`map.template.shape.${value}`)}
										</span>
									</span>
								),
							};
						})}
						onValueChange={(next) => {
							session.measure.templates.patch({ shape: next });
							session.engine.setToolMode("template");
							setOpen(false);
						}}
						itemClassName="px-2.5 text-label-medium"
					/>
				</PopoverContent>
			</Popover>
		</>
	);
}
