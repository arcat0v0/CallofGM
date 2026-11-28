import { useMemo } from "react";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { MapEngine } from "../engine/map-engine";
import { resolvedToHex, SWATCH_VARS } from "./color-utils";

/**
 * 颜色选择：一排主题色板（取自 CSS 变量，选中后写成 `#rrggbb`）+ 系统取色器。
 * 文档里存的是具体颜色值，所以换主题不会改变已画好的内容。
 */
export function ColorField({
	label,
	value,
	fallback,
	engine,
	onChange,
	className,
}: {
	label: string;
	/** 当前颜色；`null` 表示沿用主题默认色（显示为 `fallback`） */
	value: string | null;
	fallback: string;
	engine: Pick<MapEngine, "colors">;
	onChange: (hex: string) => void;
	className?: string;
}) {
	const swatches = useMemo(
		() => SWATCH_VARS.map((name) => resolvedToHex(engine.colors.resolveVar(name))),
		[engine],
	);
	const current = (value ?? fallback).toLowerCase();
	return (
		<div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
			<Label className="text-label-medium text-md-on-surface-variant">{label}</Label>
			<div className="flex flex-wrap items-center gap-1.5">
				{swatches.map((hex) => (
					<button
						key={hex}
						type="button"
						aria-label={`${label} ${hex}`}
						aria-pressed={current === hex.toLowerCase()}
						className={cn(
							"size-7 shrink-0 rounded-full border border-md-outline-variant outline-none transition-[box-shadow] focus-visible:ring-4 focus-visible:ring-focus-ring/50",
							current === hex.toLowerCase() &&
								"ring-2 ring-md-primary ring-offset-2 ring-offset-md-surface-container-highest",
						)}
						// 色板颜色是运行时从主题变量解析出的文档数据，只能用内联 style 表达
						style={{ backgroundColor: hex }}
						onClick={() => onChange(hex)}
					/>
				))}
				<input
					type="color"
					aria-label={t("map.color.custom", { label })}
					value={current}
					onChange={(event) => onChange(event.target.value)}
					className="size-7 shrink-0 cursor-pointer rounded-full border border-md-outline-variant bg-transparent p-0"
				/>
			</div>
		</div>
	);
}
