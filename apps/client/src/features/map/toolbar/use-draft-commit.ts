import { useEffect, useRef, useState } from "react";

/**
 * 「草稿 + 停手后提交」：拖动色板 / 滑块时只改本地草稿，停手 `delayMs` 后才提交一次，
 * 避免每个中间值都发一条服务端命令。外部值（服务端回写）变化时草稿同步回去。
 */
export function useDraftCommit<T>(
	value: T,
	onCommit: (value: T) => void,
	delayMs = 400,
): [T, (next: T) => void] {
	const [draft, setDraft] = useState(value);
	const committed = useRef(value);
	const commit = useRef(onCommit);
	commit.current = onCommit;

	useEffect(() => {
		committed.current = value;
		setDraft(value);
	}, [value]);

	useEffect(() => {
		if (Object.is(draft, committed.current)) {
			return;
		}
		const timer = setTimeout(() => {
			committed.current = draft;
			commit.current(draft);
		}, delayMs);
		return () => clearTimeout(timer);
	}, [draft, delayMs]);

	return [draft, setDraft];
}
