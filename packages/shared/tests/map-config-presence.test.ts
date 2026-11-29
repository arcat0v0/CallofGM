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

describe("MapConfig.weather", () => {
	test("旧配置与部分天气配置填入默认值", () => {
		expect(MapConfig.parse({ grid: { size: 120 } }).weather).toEqual({
			type: "none", intensity: 0.5, windDirection: 0, windSpeed: 0,
		});
		expect(MapConfig.parse({ weather: { type: "snow" } }).weather).toEqual({
			type: "snow", intensity: 0.5, windDirection: 0, windSpeed: 0,
		});
	});

	test("接受全部类型和边界，拒绝无效天气配置", () => {
		for (const type of ["none", "rain", "snow", "fog", "leaves", "fireflies", "ash"]) {
			const weather = { type, intensity: 1, windDirection: 360, windSpeed: 0.3 };
			expect(MapConfig.parse(JSON.parse(JSON.stringify({ weather }))).weather).toEqual(weather);
		}
		for (const weather of [
			{ type: "storm" }, { intensity: -0.1 }, { intensity: 1.01 },
			{ windDirection: -1 }, { windDirection: 361 }, { windSpeed: 1.01 },
		]) {
			expect(MapConfig.safeParse({ weather }).success).toBe(false);
		}
	});
});
