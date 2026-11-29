import type { ColorSchemePreference } from "@cogm/shared";
import { Monitor, Moon, Sun } from "lucide-react";
import type { ComponentType } from "react";
import { toast } from "sonner";
import { SegmentedControl } from "@/components/shared/segmented-control";
import { t } from "@/i18n";
import { saveColorSchemePreference } from "@/lib/color-scheme-sync";
import { cn } from "@/lib/utils";
import { useColorSchemeStore } from "@/stores/color-scheme-store";

const OPTIONS: {
	value: ColorSchemePreference;
	labelKey: string;
	icon: ComponentType<{ className?: string }>;
}[] = [
	{ value: "light", labelKey: "colorScheme.light", icon: Sun },
	{ value: "dark", labelKey: "colorScheme.dark", icon: Moon },
	{ value: "system", labelKey: "colorScheme.system", icon: Monitor },
];

/**
 * 浅色 / 深色 / 跟随系统三段式切换。
 * 当前主题只支持一种配色时（themeLock）控件禁用、选中被锁定的配色并提示原因。
 */
function ColorSchemeControl({
	className,
	itemClassName,
}: {
	className?: string;
	itemClassName?: string;
}) {
	const preference = useColorSchemeStore((state) => state.preference);
	const themeLock = useColorSchemeStore((state) => state.themeLock);
	const locked = themeLock !== null;

	return (
		<div className="flex min-w-0 flex-col gap-1.5">
			<SegmentedControl
				aria-label={t("colorScheme.label")}
				value={themeLock ?? preference}
				options={OPTIONS.map((option) => ({
					value: option.value,
					disabled: locked,
					label: (
						<>
							<option.icon />
							{t(option.labelKey)}
						</>
					),
				}))}
				onValueChange={(value) => {
					void saveColorSchemePreference(value).catch(() =>
						toast.error(t("colorScheme.saveFailed")),
					);
				}}
				className={className}
				itemClassName={cn("gap-1.5 px-2 text-label-medium", itemClassName)}
			/>
			{locked ? (
				<p role="status" className="text-md-on-surface-variant text-label-small">
					{t(
						themeLock === "light"
							? "colorScheme.lockedLight"
							: "colorScheme.lockedDark",
					)}
				</p>
			) : null}
		</div>
	);
}

export { ColorSchemeControl };
