import { z } from "zod";

/** 站点配色偏好：浅色 / 深色 / 跟随系统。 */
export const ColorSchemePreference = z.enum(["light", "dark", "system"]);
export type ColorSchemePreference = z.infer<typeof ColorSchemePreference>;

export const DEFAULT_COLOR_SCHEME_PREFERENCE: ColorSchemePreference = "system";

/** 当前登录账号的个人偏好；缺省值由服务端补齐。 */
export const UserPreferencesDto = z.object({
	colorScheme: ColorSchemePreference,
});
export type UserPreferencesDto = z.infer<typeof UserPreferencesDto>;

/** PUT 语义为整体替换：当前只有 colorScheme 一项。 */
export const UpdateUserPreferencesRequest = z.object({
	colorScheme: ColorSchemePreference,
});
export type UpdateUserPreferencesRequest = z.infer<
	typeof UpdateUserPreferencesRequest
>;
