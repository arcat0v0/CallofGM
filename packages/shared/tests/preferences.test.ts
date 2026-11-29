import { describe, expect, test } from "bun:test";
import {
	ColorSchemePreference,
	DEFAULT_COLOR_SCHEME_PREFERENCE,
	UpdateUserPreferencesRequest,
	UserPreferencesDto,
} from "../src/preferences";

describe("color scheme preference", () => {
	test("accepts the three modes and defaults to system", () => {
		for (const value of ["light", "dark", "system"]) {
			expect(ColorSchemePreference.parse(value)).toBe(value);
		}
		expect(DEFAULT_COLOR_SCHEME_PREFERENCE).toBe("system");
	});

	test("rejects unknown values and missing fields", () => {
		expect(ColorSchemePreference.safeParse("sepia").success).toBe(false);
		expect(UserPreferencesDto.safeParse({}).success).toBe(false);
		expect(
			UpdateUserPreferencesRequest.safeParse({ colorScheme: "auto" }).success,
		).toBe(false);
		expect(
			UpdateUserPreferencesRequest.parse({ colorScheme: "dark" }),
		).toEqual({ colorScheme: "dark" });
	});
});
