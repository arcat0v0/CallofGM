/** 选择集合运算（纯函数）：点选、Shift 追加、框选。 */

export interface ClickSelectionInput {
	current: readonly string[];
	hitId: string;
	/** Shift 追加 / 取消 */
	additive: boolean;
}

export interface ClickSelectionOutcome {
	/** 按下时立即生效的选择 */
	selection: string[];
	/** 抬起时（没有拖动）再收束：普通点击多选集合中的一员 → 只留它；Shift 点击已选 → 取消它 */
	onTap: "none" | "collapse" | "remove";
}

/**
 * 按下 token 时的选择规则。
 * 已选集合里的 token 按下不立刻改变集合（要允许整组拖动），抬起且没有拖动才收束。
 */
export function selectOnPress(input: ClickSelectionInput): ClickSelectionOutcome {
	const { current, hitId, additive } = input;
	const selected = current.includes(hitId);
	if (additive) {
		return selected
			? { selection: [...current], onTap: "remove" }
			: { selection: [...current, hitId], onTap: "none" };
	}
	if (selected) {
		return {
			selection: [...current],
			onTap: current.length > 1 ? "collapse" : "none",
		};
	}
	return { selection: [hitId], onTap: "none" };
}

export function applyTapOutcome(
	selection: readonly string[],
	hitId: string,
	onTap: ClickSelectionOutcome["onTap"],
): string[] {
	switch (onTap) {
		case "collapse":
			return [hitId];
		case "remove":
			return selection.filter((id) => id !== hitId);
		default:
			return [...selection];
	}
}

/** 框选结果：追加模式并入已有选择（去重，保持原顺序），否则整体替换 */
export function mergeBoxSelection(
	base: readonly string[],
	boxed: readonly string[],
	additive: boolean,
): string[] {
	if (!additive) {
		return [...boxed];
	}
	const merged = [...base];
	for (const id of boxed) {
		if (!merged.includes(id)) {
			merged.push(id);
		}
	}
	return merged;
}
