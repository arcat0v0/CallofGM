import { Keyboard, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { t, useI18nVersion } from "@/i18n";
import { cn } from "@/lib/utils";
import {
	DEFAULT_MAP_KEYBINDINGS,
	formatKeyLabel,
	isDefaultMapKeybindings,
	type KeybindingConflict,
	MAP_KEYBINDING_ACTIONS,
	type MapKeybindingAction,
	resetAllMapKeybindings,
	resetMapKeybinding,
	selectableKeysForAction,
	setMapKeybinding,
	setMapKeybindingFromEvent,
	useMapKeybindings,
} from "./keybindings";

function formatConflict(conflict: KeybindingConflict): string | null {
	switch (conflict.kind) {
		case "modifierOnly":
			return null;
		case "composing":
			return t("map.keys.conflict.composing");
		case "modifierNotAllowed":
			return t("map.keys.conflict.modifierNotAllowed");
		case "unsupported":
			return t("map.keys.conflict.unsupported");
		case "browserReserved":
			return t("map.keys.conflict.browserReserved");
		case "protected":
			return t(`map.keys.conflict.protected.${conflict.reason}`);
		case "appReserved":
			return t(`map.keys.conflict.appReserved.${conflict.reason}`);
		case "voicePtt":
			return t("map.keys.conflict.voicePtt", { key: conflict.keyLabel });
		case "duplicate":
			return t("map.keys.conflict.duplicate", {
				action: t(`map.keys.action.${conflict.conflictAction}`),
			});
	}
}

/**
 * 地图自定义快捷键面板（嵌入「显示与画质」面板）：
 * 支持点击录制单键、触屏/下拉改选、冲突检测、单项/全部重置、固定保护键与拖动路径说明。
 */
export function MapKeybindingsControl() {
	useI18nVersion();
	const bindings = useMapKeybindings();
	const [recording, setRecording] = useState<MapKeybindingAction | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [status, setStatus] = useState<string | null>(null);
	const isDefault = isDefaultMapKeybindings(bindings);

	function applyToken(action: MapKeybindingAction, token: string) {
		const result = setMapKeybinding(action, token);
		if (!result.ok) {
			const message = formatConflict(result.conflict);
			if (message) {
				setError(message);
				setStatus(null);
			}
			return;
		}
		setRecording(null);
		setError(null);
		setStatus(
			t("map.keys.saved", {
				action: t(`map.keys.action.${action}`),
				key: formatKeyLabel(result.bindings[action]),
			}),
		);
	}

	function handleRecordKeyDown(
		action: MapKeybindingAction,
		event: React.KeyboardEvent<HTMLButtonElement>,
	) {
		if (recording !== action) {
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		if (event.key === "Escape") {
			setRecording(null);
			setError(null);
			return;
		}
		const result = setMapKeybindingFromEvent(action, event.nativeEvent);
		if (!result.ok) {
			const message = formatConflict(result.conflict);
			if (message) {
				setError(message);
				setStatus(null);
			}
			return;
		}
		setRecording(null);
		setError(null);
		setStatus(
			t("map.keys.saved", {
				action: t(`map.keys.action.${action}`),
				key: formatKeyLabel(result.bindings[action]),
			}),
		);
	}

	function handleResetOne(action: MapKeybindingAction) {
		const result = resetMapKeybinding(action);
		if (!result.ok) {
			const message = formatConflict(result.conflict);
			if (message) {
				setError(message);
				setStatus(null);
			}
			return;
		}
		setRecording(null);
		setError(null);
		setStatus(
			t("map.keys.saved", {
				action: t(`map.keys.action.${action}`),
				key: formatKeyLabel(result.bindings[action]),
			}),
		);
	}

	function handleResetAll() {
		resetAllMapKeybindings();
		setRecording(null);
		setError(null);
		setStatus(t("map.keys.resetDone"));
	}

	return (
		<div
			data-slot="map-keybindings"
			className="border-md-outline-variant/40 flex min-w-0 flex-col gap-2.5 border-t pt-3"
		>
			<div className="flex items-center justify-between gap-2">
				<div className="flex min-w-0 items-center gap-1.5">
					<Keyboard className="text-md-on-surface-variant size-4 shrink-0" />
					<h3 className="text-label-large-emph truncate">{t("map.keys.title")}</h3>
				</div>
				<Button
					type="button"
					variant="ghost"
					size="xs"
					disabled={isDefault}
					className="h-7 px-2.5 text-label-small"
					onClick={handleResetAll}
				>
					{t("map.keys.resetAll")}
				</Button>
			</div>

			<div className="flex min-w-0 flex-col gap-1.5">
				{MAP_KEYBINDING_ACTIONS.map((action) => {
					const label = t(`map.keys.action.${action}`);
					const current = bindings[action];
					const keyLabel = formatKeyLabel(current);
					const isRecording = recording === action;
					const customized = current !== DEFAULT_MAP_KEYBINDINGS[action];
					return (
						<div
							key={action}
							className="bg-md-surface-container-low/70 flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5"
						>
							<span className="text-label-medium min-w-0 flex-1 truncate">
								{label}
							</span>
							<div className="flex shrink-0 items-center gap-1">
								<button
									type="button"
									aria-pressed={isRecording}
									aria-label={t("map.keys.recordButton", {
										action: label,
										key: keyLabel,
									})}
									className={cn(
										"min-h-8 min-w-14 rounded-md px-2 font-mono text-label-small transition-colors outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/50",
										isRecording
											? "bg-md-secondary-container text-md-on-secondary-container ring-2 ring-md-secondary"
											: "bg-md-surface-container-high text-md-on-surface hover:bg-md-surface-container-highest",
									)}
									onClick={() => {
										setError(null);
										setStatus(null);
										setRecording(isRecording ? null : action);
									}}
									onBlur={() => {
										if (isRecording) {
											setRecording(null);
										}
									}}
									onKeyDown={(event) => handleRecordKeyDown(action, event)}
								>
									{isRecording ? t("map.keys.recording") : keyLabel}
								</button>

								<Select
									value={current}
									onValueChange={(value) => applyToken(action, value)}
								>
									<SelectTrigger
										aria-label={t("map.keys.chooseKey", { action: label })}
										className="h-8 w-8 shrink-0 justify-center px-0 [&>[data-slot=select-value]]:sr-only"
									>
										<SelectValue />
									</SelectTrigger>
									<SelectContent
										data-scheme-island="dark"
										position="popper"
										align="end"
										className="max-h-60"
									>
										<SelectGroup>
											{selectableKeysForAction(action).map((token) => (
												<SelectItem key={token} value={token}>
													{formatKeyLabel(token)}
												</SelectItem>
											))}
										</SelectGroup>
									</SelectContent>
								</Select>

								{customized ? (
									<IconButton
										size="xs"
										variant="text"
										aria-label={t("map.keys.resetOne", { action: label })}
										title={t("map.keys.resetOne", { action: label })}
										onClick={() => handleResetOne(action)}
									>
										<RotateCcw className="size-3.5" />
									</IconButton>
								) : null}
							</div>
						</div>
					);
				})}
			</div>

			{recording ? (
				<p role="status" className="text-md-secondary text-label-small">
					{t("map.keys.recordingHint")}
				</p>
			) : null}
			{error ? (
				<p
					role="alert"
					className="bg-md-error-container/25 text-md-error rounded-lg px-2.5 py-1.5 text-label-small"
				>
					{error}
				</p>
			) : status ? (
				<p role="status" className="text-md-on-surface-variant text-label-small">
					{status}
				</p>
			) : null}

			<div className="bg-md-surface-container-low/60 flex flex-col gap-1 rounded-lg p-2.5">
				<p className="text-label-medium-emph">{t("map.keys.movePathTitle")}</p>
				<p className="text-md-on-surface-variant text-label-small leading-relaxed">
					{t("map.keys.movePathGuide", {
						add: formatKeyLabel(bindings.addWaypoint),
						undo: formatKeyLabel(bindings.undoWaypoint),
					})}
				</p>
			</div>

			<div className="flex flex-col gap-0.5">
				<p className="text-md-on-surface-variant text-label-small font-medium">
					{t("map.keys.fixedTitle")}
				</p>
				<p className="text-md-on-surface-variant text-label-small leading-relaxed">
					{t("map.keys.fixedList")}
				</p>
			</div>
		</div>
	);
}
