import { useEffect, useId, useRef, useState } from "react";
import { Label } from "@/components/ui/label";
import { NumberStepper } from "@/components/ui/number-stepper";

/** 数值输入：编辑过程中只改本地草稿，停手片刻后才提交一次，避免每次加减都发一条命令 */
export function TokenNumberField({
	label,
	value,
	min,
	max,
	step,
	disabled,
	onCommit,
	delayMs = 350,
}: {
	label: string;
	value: number;
	min: number;
	max: number;
	step: number;
	disabled?: boolean;
	onCommit: (value: number) => void;
	delayMs?: number;
}) {
	const id = useId();
	const [draft, setDraft] = useState(String(value));
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const committed = useRef(value);

	useEffect(() => {
		committed.current = value;
		setDraft(String(value));
	}, [value]);

	useEffect(
		() => () => {
			if (timer.current !== null) {
				clearTimeout(timer.current);
			}
		},
		[],
	);

	function change(text: string) {
		setDraft(text);
		if (timer.current !== null) {
			clearTimeout(timer.current);
		}
		timer.current = setTimeout(() => {
			timer.current = null;
			const parsed = Number(text.trim());
			if (!Number.isFinite(parsed)) {
				setDraft(String(committed.current));
				return;
			}
			const next = Math.min(max, Math.max(min, parsed));
			if (next !== committed.current) {
				committed.current = next;
				onCommit(next);
			}
			setDraft(String(next));
		}, delayMs);
	}

	return (
		<div className="flex min-w-0 flex-col gap-1">
			<Label htmlFor={id} className="text-label-medium text-md-on-surface-variant">
				{label}
			</Label>
			<NumberStepper
				id={id}
				size="sm"
				label={label}
				value={draft}
				min={min}
				max={max}
				step={step}
				disabled={disabled}
				onValueChange={change}
			/>
		</div>
	);
}
