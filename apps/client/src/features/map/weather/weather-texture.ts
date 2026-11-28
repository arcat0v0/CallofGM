import { Texture } from "pixi.js";
import type { ActiveWeather } from "./weather-model";

const SHAPES = {
	rain: [4, 36, "#c6e8ff"],
	snow: [12, 12, "#eef9ff"],
	fog: [256, 160, "#d1e8e9"],
	leaves: [22, 16, "#e69240"],
	fireflies: [24, 24, "#fff28c"],
	ash: [9, 9, "#e1c9bd"],
} as const;

export function createWeatherTexture(type: ActiveWeather, document: Document): Texture {
	const [width, height, color] = SHAPES[type];
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext("2d");
	if (!ctx) return Texture.WHITE;
	ctx.fillStyle = color;
	if (type === "rain") {
		const fade = ctx.createLinearGradient(0, 0, 0, height);
		fade.addColorStop(0, color + "00");
		fade.addColorStop(1, color);
		ctx.fillStyle = fade;
		ctx.fillRect(1, 0, 2, height);
	} else if (type === "leaves") {
		ctx.beginPath();
		ctx.moveTo(1, 11);
		ctx.quadraticCurveTo(5, 0, 21, 3);
		ctx.quadraticCurveTo(13, 17, 1, 11);
		ctx.fill();
		ctx.strokeStyle = "#914519";
		ctx.beginPath();
		ctx.moveTo(1, 13);
		ctx.lineTo(17, 5);
		ctx.stroke();
	} else {
		ctx.translate(width / 2, height / 2);
		ctx.scale(width / 2, height / 2);
		const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
		glow.addColorStop(0, color);
		glow.addColorStop(type === "fog" ? 0.4 : 0.34, color + (type === "snow" ? "e6" : "66"));
		glow.addColorStop(1, color + "00");
		ctx.fillStyle = glow;
		ctx.fillRect(-1, -1, 2, 2);
		if (type === "fireflies") {
			ctx.fillStyle = "#ffffdc";
			ctx.beginPath();
			ctx.arc(0, 0, 0.13, 0, Math.PI * 2);
			ctx.fill();
		}
	}
	return Texture.from(canvas, true);
}
