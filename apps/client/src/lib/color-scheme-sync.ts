import type { ColorSchemePreference, UserPreferencesDto } from "@cogm/shared";
import { useColorSchemeStore } from "@/stores/color-scheme-store";
import { useIdentityStore } from "@/stores/identity-store";
import { api } from "./api";

let hydratedFor: string | null = null;

/** 登出后清掉记忆，下一个登录账号重新以服务端偏好为准。 */
export function resetColorSchemeSync(): void {
	hydratedFor = null;
}

/** 登录后以服务端偏好为准并回写本地缓存；同一账号每次页面加载只拉取一次。 */
export async function hydrateColorSchemePreference(
	userId: string,
): Promise<void> {
	if (hydratedFor === userId) {
		return;
	}
	hydratedFor = userId;
	try {
		const remote = await api<UserPreferencesDto>("/me/preferences");
		if (hydratedFor === userId) {
			useColorSchemeStore.getState().setPreference(remote.colorScheme);
		}
	} catch (error) {
		if (hydratedFor === userId) {
			hydratedFor = null;
		}
		console.error("load color scheme preference failed", error);
	}
}

/** 用户切换配色：本地立即生效并缓存，已登录时再写服务端。 */
export async function saveColorSchemePreference(
	preference: ColorSchemePreference,
): Promise<void> {
	useColorSchemeStore.getState().setPreference(preference);
	if (!useIdentityStore.getState().account) {
		return;
	}
	try {
		await api<UserPreferencesDto>("/me/preferences", {
			method: "PUT",
			body: JSON.stringify({ colorScheme: preference }),
		});
	} catch (error) {
		console.error("save color scheme preference failed", error);
		throw error;
	}
}
