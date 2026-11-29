import type { ColorSchemePreference } from "@cogm/shared";
import { create } from "zustand";
import {
	readSystemScheme,
	resolveColorScheme,
	SYSTEM_DARK_QUERY,
} from "@/lib/color-scheme";
import {
	applyDocumentScheme,
	type ResolvedScheme,
} from "@/lib/document-scheme";
import {
	readColorSchemePreference,
	writeColorSchemePreference,
} from "@/lib/storage";

type ColorSchemeState = {
	/** 用户选择：浅色 / 深色 / 跟随系统（localStorage 缓存，登录后以服务端为准）。 */
	preference: ColorSchemePreference;
	systemScheme: ResolvedScheme;
	/** 当前主题仅支持一种配色时的强制值，null 表示不锁定。 */
	themeLock: ResolvedScheme | null;
	/** 实际生效的明暗。 */
	resolved: ResolvedScheme;
	/** 仅更新本地偏好与缓存；服务端同步见 lib/color-scheme-sync。 */
	setPreference: (preference: ColorSchemePreference) => void;
	setSystemScheme: (scheme: ResolvedScheme) => void;
	setThemeLock: (lock: ResolvedScheme | null) => void;
};

function initialState() {
	const preference = readColorSchemePreference();
	const systemScheme = readSystemScheme();
	return {
		preference,
		systemScheme,
		themeLock: null,
		resolved: resolveColorScheme({ preference, systemScheme, themeLock: null }),
	};
}

export const useColorSchemeStore = create<ColorSchemeState>((set, get) => {
	const update = (
		patch: Partial<
			Pick<ColorSchemeState, "preference" | "systemScheme" | "themeLock">
		>,
	) => {
		const next = { ...get(), ...patch };
		set({ ...patch, resolved: resolveColorScheme(next) });
	};
	return {
		...initialState(),
		setPreference(preference) {
			writeColorSchemePreference(preference);
			update({ preference });
		},
		setSystemScheme(systemScheme) {
			update({ systemScheme });
		},
		setThemeLock(themeLock) {
			update({ themeLock });
		},
	};
});

/**
 * 启动配色管理：立即写入 <html>，之后跟随 store 与系统明暗变化。
 * index.html 的首帧脚本已先行写过一次 data-scheme，这里负责保持后续一致。
 */
export function startColorScheme(): () => void {
	const store = useColorSchemeStore;
	store.setState(initialState());
	applyDocumentScheme(store.getState().resolved);
	const unsubscribe = store.subscribe((state, previous) => {
		if (state.resolved !== previous.resolved) {
			applyDocumentScheme(state.resolved);
		}
	});
	const media =
		typeof window !== "undefined" && window.matchMedia
			? window.matchMedia(SYSTEM_DARK_QUERY)
			: null;
	const onSystemChange = (event: MediaQueryListEvent) => {
		store.getState().setSystemScheme(event.matches ? "dark" : "light");
	};
	media?.addEventListener("change", onSystemChange);
	return () => {
		unsubscribe();
		media?.removeEventListener("change", onSystemChange);
	};
}
