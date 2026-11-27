import { describe, expect, test } from "bun:test";
import { defaultMapConfig, holderColor, MapConfig } from "../src";

describe("MapConfig.fog", () => {
	test("旧配置没有 fog 字段时默认关闭，保持向后兼容", () => {
		const legacy = MapConfig.parse({
			grid: { type: "square", size: 100 },
			canvas: { width: 2000, height: 1500 },
		});
		expect(legacy.fog).toEqual({ enabled: false });
		expect(defaultMapConfig().fog.enabled).toBe(false);
	});

	test("可以显式启用，并经 JSON 往返保持", () => {
		const config = defaultMapConfig({ fog: { enabled: true } });
		expect(
			MapConfig.parse(JSON.parse(JSON.stringify(config))).fog.enabled,
		).toBe(true);
	});
});

describe("holderColor", () => {
	test("同一席位颜色稳定，不同席位大概率不同", () => {
		expect(holderColor("user:abc")).toBe(holderColor("user:abc"));
		expect(holderColor("user:abc")).toMatch(/^hsl\(\d+ 75% 62%\)$/);
		const colors = new Set(
			["user:a", "user:b", "player:c", "gm:d", "user:e"].map(holderColor),
		);
		expect(colors.size).toBeGreaterThan(2);
	});
});
