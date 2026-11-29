import type { MapPoint } from "@cogm/shared";
import { Container, Graphics, Text } from "pixi.js";

export interface LabelStyle {
	fill: number;
	background: number;
	backgroundAlpha: number;
	/** 屏幕像素 */
	fontSize: number;
	bold?: boolean;
}

interface PooledLabel {
	box: Container;
	bg: Graphics;
	text: Text;
	signature: string;
}

/**
 * 屏幕恒定大小的文字标签池：标尺与模板预览的距离标签随缩放保持可读（容器反向缩放），
 * 每帧 `begin → place* → end`，复用显示对象避免反复生成文字纹理。
 */
export class LabelPool {
	private readonly labels: PooledLabel[] = [];
	private used = 0;

	constructor(
		private readonly parent: Container,
		private readonly fontFamily: string,
		private readonly textResolution: number,
	) {}

	begin(): void {
		this.used = 0;
	}

	place(
		content: string,
		at: MapPoint,
		viewScale: number,
		style: LabelStyle,
		/** 标签相对锚点向上偏移的屏幕像素 */
		lift = 14,
	): void {
		let label = this.labels[this.used];
		if (!label) {
			label = this.create();
			this.labels.push(label);
		}
		this.used += 1;
		const inverse = 1 / Math.max(viewScale, 1e-6);
		label.box.visible = true;
		label.box.scale.set(inverse);
		label.box.position.set(at.x, at.y - lift * inverse);
		const signature = `${content}|${style.fill}|${style.background}|${style.backgroundAlpha}|${style.fontSize}|${style.bold === true}`;
		if (label.signature === signature) {
			return;
		}
		label.signature = signature;
		label.text.text = content;
		label.text.style.fontSize = style.fontSize;
		label.text.style.fontWeight = style.bold ? "700" : "500";
		label.text.style.fill = style.fill;
		const padX = style.fontSize * 0.6;
		const padY = style.fontSize * 0.3;
		const width = label.text.width + padX * 2;
		const height = label.text.height + padY * 2;
		label.bg
			.clear()
			.roundRect(-width / 2, -height / 2, width, height, height / 2)
			.fill({ color: style.background, alpha: style.backgroundAlpha });
	}

	end(): void {
		for (let index = this.used; index < this.labels.length; index += 1) {
			(this.labels[index] as PooledLabel).box.visible = false;
		}
	}

	/** 有标签在显示 */
	get visibleCount(): number {
		return this.used;
	}

	private create(): PooledLabel {
		const box = new Container({ label: "measure-label" });
		box.eventMode = "none";
		const bg = new Graphics();
		const text = new Text({
			text: "",
			style: { fontFamily: this.fontFamily, fontWeight: "600", fill: 0xffffff },
		});
		text.resolution = this.textResolution;
		text.anchor.set(0.5);
		box.addChild(bg, text);
		this.parent.addChild(box);
		return { box, bg, text, signature: "" };
	}

	destroy(): void {
		for (const label of this.labels) {
			label.box.destroy({ children: true });
		}
		this.labels.length = 0;
		this.used = 0;
	}
}
