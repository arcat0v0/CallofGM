import { getRuleComponent } from "@/rules/registry";
import { SessionSettingsDefaults, type SessionSettings } from "@cogm/shared";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { sendSessionCommand } from "@/lib/session-socket";
import { usePlayStore } from "@/stores/play-store";
import { DiceSkinSelector } from "@/features/dice-skin/dice-skin-selector";
import { MapQualityControl } from "@/features/map/map-quality-control";
import { ColorSchemeControl } from "@/features/preferences/color-scheme-control";

function GmSessionSettingsDialog({
	open,
	onOpenChange,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}) {
	const settings = usePlayStore((state) => state.settings);
	const ruleId = usePlayStore((state) => state.ruleId);
	const automationLevels = ruleId ? getRuleComponent(ruleId)?.metadata.automationLevels : undefined;
	const diceSkin = settings.diceSkin ?? SessionSettingsDefaults.diceSkin;

	function update(patch: Partial<SessionSettings>) {
		sendSessionCommand("session:settings", { ...settings, ...patch });
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{t("gm.console.settingsTitle")}</DialogTitle>
					<DialogDescription>
						{t("gm.workbench.settingsDescription")}
					</DialogDescription>
				</DialogHeader>
				{automationLevels?.map((level) => <div key={level.id} className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-label-large">{level.label}</span>
						<span className="text-md-on-surface-variant text-label-small">{level.description}</span>
					</div>
					<Switch aria-label={level.label} checked={settings.automationLevel === level.id}
						onCheckedChange={(checked) => update({ automationLevel: checked ? level.id : "off" })} />
				</div>)}
				<div className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-foreground text-label-large">
							{t("gm.console.sharePcSheets")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("gm.console.sharePcSheetsDescription")}
						</span>
					</div>
					<Switch
						aria-label={t("gm.console.sharePcSheets")}
						checked={settings.sharePcSheets}
						onCheckedChange={(checked) =>
							update({ sharePcSheets: Boolean(checked) })
						}
					/>
				</div>
				<div className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-foreground text-label-large">
							{t("gm.console.obSeePcState")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("gm.console.obSeePcStateDescription")}
						</span>
					</div>
					<Switch
						aria-label={t("gm.console.obSeePcState")}
						checked={settings.obSeePcState}
						onCheckedChange={(checked) =>
							update({ obSeePcState: Boolean(checked) })
						}
					/>
				</div>
				<div className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-foreground text-label-large">
							{t("gm.console.allowPlayerDrawings")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("gm.console.allowPlayerDrawingsDescription")}
						</span>
					</div>
					<Switch
						aria-label={t("gm.console.allowPlayerDrawings")}
						checked={settings.allowPlayerDrawings}
						onCheckedChange={(checked) =>
							update({ allowPlayerDrawings: Boolean(checked) })
						}
					/>
				</div>
				<div className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-foreground text-label-large">
							{t("gm.console.shareCursors")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("gm.console.shareCursorsDescription")}
						</span>
					</div>
					<Switch
						aria-label={t("gm.console.shareCursors")}
						checked={settings.shareCursors}
						onCheckedChange={(checked) =>
							update({ shareCursors: Boolean(checked) })
						}
					/>
				</div>
				<div className="bg-md-surface-container flex items-center justify-between gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-foreground text-label-large">
							{t("gm.console.showMapPortraits")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("gm.console.showMapPortraitsDescription")}
						</span>
					</div>
					<Switch
						aria-label={t("gm.console.showMapPortraits")}
						checked={settings.showMapPortraits}
						onCheckedChange={(checked) =>
							update({ showMapPortraits: Boolean(checked) })
						}
					/>
				</div>
				<div className="bg-md-surface-container-low flex flex-col gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-md-tertiary text-label-large">
							{t("diceSkin.sessionLabel")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("diceSkin.sessionDescription")}
						</span>
					</div>
					<DiceSkinSelector
						value={diceSkin}
						onValueChange={(value) => update({ diceSkin: value })}
					/>
				</div>
				<div className="bg-md-surface-container-low flex flex-col gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-md-tertiary text-label-large">
							{t("colorScheme.label")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("colorScheme.description")}
						</span>
					</div>
					<ColorSchemeControl />
				</div>
				<div className="bg-md-surface-container-low flex flex-col gap-3 rounded-lg px-4 py-3">
					<div className="flex min-w-0 flex-col">
						<span className="text-md-tertiary text-label-large">
							{t("map.quality.label")}
						</span>
						<span className="text-md-on-surface-variant text-label-small">
							{t("map.quality.description")}
						</span>
					</div>
					<MapQualityControl />
				</div>
			</DialogContent>
		</Dialog>
	);
}

export { GmSessionSettingsDialog };
