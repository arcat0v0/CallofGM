import type { ColorSchemePreference } from "@cogm/shared";
import type { ResolvedScheme } from "./document-scheme";

export const SYSTEM_DARK_QUERY = "(prefers-color-scheme: dark)";

export type ColorSchemeInputs = {
	preference: ColorSchemePreference;
	systemScheme: ResolvedScheme;
	/** 当前主题只支持一种配色时的强制值；优先级高于用户偏好。 */
	themeLock: ResolvedScheme | null;
};

/** 解析优先级：主题锁定 > 用户偏好（system 跟随系统）。 */
export function resolveColorScheme(inputs: ColorSchemeInputs): ResolvedScheme {
	if (inputs.themeLock) {
		return inputs.themeLock;
	}
	return inputs.preference === "system"
		? inputs.systemScheme
		: inputs.preference;
}

export function readSystemScheme(): ResolvedScheme {
	if (typeof window === "undefined" || !window.matchMedia) {
		return "dark";
	}
	return window.matchMedia(SYSTEM_DARK_QUERY).matches ? "dark" : "light";
}
