import { Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export interface EndEncounterButtonProps {
	/** 规则提供的结束动作文案（如「结束战斗」「结束遭遇」） */
	label: string;
	/** 仅在战斗进行中且当前用户具备操作权限时允许打开与确认 */
	canEnd: boolean;
	/** 用户明确确认后触发，每次打开最多执行一次 */
	onConfirm: () => void;
}

/**
 * 战斗追踪器通用的「结束战斗」二次确认入口：
 * 防止误触紧邻「下一位」的结束按钮直接清空行动顺序；各规则只传入自己的文案与结束命令。
 */
export function EndEncounterButton({
	label,
	canEnd,
	onConfirm,
}: EndEncounterButtonProps) {
	const [open, setOpen] = useState(false);
	const confirmedRef = useRef(false);

	useEffect(() => {
		if (!canEnd) {
			setOpen(false);
			confirmedRef.current = false;
		}
	}, [canEnd]);

	const dialogOpen = open && canEnd;

	function handleOpen() {
		if (!canEnd) {
			return;
		}
		confirmedRef.current = false;
		setOpen(true);
	}

	function handleOpenChange(nextOpen: boolean) {
		if (!nextOpen) {
			setOpen(false);
			return;
		}
		if (canEnd) {
			confirmedRef.current = false;
			setOpen(true);
		}
	}

	function handleConfirm() {
		if (!canEnd || !open || confirmedRef.current) {
			setOpen(false);
			return;
		}
		confirmedRef.current = true;
		setOpen(false);
		onConfirm();
	}

	return (
		<>
			<Button
				type="button"
				variant="dangerSoft"
				size="sm"
				disabled={!canEnd}
				onClick={handleOpen}
			>
				<Square data-icon="inline-start" />
				{label}
			</Button>
			<ConfirmDialog
				open={dialogOpen}
				onOpenChange={handleOpenChange}
				icon={Square}
				title={t("turnTracker.endConfirmTitle", { action: label })}
				description={t("turnTracker.endConfirmDescription")}
				confirmLabel={t("turnTracker.endConfirmAction", { action: label })}
				confirmIcon={Square}
				variant="danger"
				onConfirm={handleConfirm}
			/>
		</>
	);
}
