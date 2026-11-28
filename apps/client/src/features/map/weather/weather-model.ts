import type { MapWeatherConfig } from "@cogm/shared";
import type { MapQualityTier } from "../engine/quality";

export const WEATHER_STYLES = {
	rain: { count: 680, fall: 570, drift: 12, scale: 1, opacity: 0.72, spin: 0 },
	snow: { count: 380, fall: 52, drift: 14, scale: 1, opacity: 0.9, spin: 0 },
	fog: { count: 24, fall: 3, drift: 19, scale: 2, opacity: 0.27, spin: 0 },
	leaves: { count: 130, fall: 86, drift: 35, scale: 1, opacity: 0.9, spin: 1.2 },
	fireflies: { count: 115, fall: -6, drift: 11, scale: 1, opacity: 0.9, spin: 0 },
	ash: { count: 320, fall: -38, drift: 20, scale: 0.8, opacity: 0.8, spin: 0 },
} as const;

export type ActiveWeather = keyof typeof WEATHER_STYLES;

const QUALITY_DENSITY = { high: 1, medium: 0.5, low: 0.2 } as const;

export function weatherParticleCount(
	weather: MapWeatherConfig,
	tier: MapQualityTier,
	width: number,
	height: number,
): number {
	if (weather.type === "none" || weather.intensity === 0 || width <= 0 || height <= 0) {
		return 0;
	}
	const area = Math.min(2, Math.max(0.4, (width * height) / (1440 * 900)));
	return Math.max(
		1,
		Math.round(WEATHER_STYLES[weather.type].count *
			weather.intensity * QUALITY_DENSITY[tier] * area),
	);
}

export function weatherRandom(seed: number): () => number {
	return () => {
		seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
		return seed / 0x100000000;
	};
}

export function wrapWeatherPosition(value: number, size: number, margin: number): number {
	if (value >= -margin && value < size + margin) return value;
	const span = size + 2 * margin;
	return (((value + margin) % span + span) % span) - margin;
}
