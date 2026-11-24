import { useSyncExternalStore } from "react";

export type ResolvedScheme = "light" | "dark";

/** 当前生效的明暗：以 <html data-scheme> 为唯一事实来源，缺省为深色。 */
export function readDocumentScheme(): ResolvedScheme {
	return document.documentElement.getAttribute("data-scheme") === "light"
		? "light"
		: "dark";
}

function subscribe(onChange: () => void): () => void {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-scheme"],
	});
	return () => observer.disconnect();
}

/** 订阅 <html data-scheme>，供不能只靠 CSS token 的第三方组件（如 sonner）使用。 */
export function useDocumentScheme(): ResolvedScheme {
	return useSyncExternalStore(subscribe, readDocumentScheme, () => "dark");
}
