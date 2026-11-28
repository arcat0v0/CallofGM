import { useSyncExternalStore } from "react";
import { EMPTY_LIST, type ExternalList } from "./types";

/** 订阅一份外部列表；传 null / undefined 时得到空列表（保持 hook 调用顺序稳定） */
export function useExternalList<T>(
	list: ExternalList<T> | null | undefined,
): readonly T[] {
	const source = (list ?? EMPTY_LIST) as ExternalList<T>;
	return useSyncExternalStore(source.subscribe, source.get, source.get);
}
