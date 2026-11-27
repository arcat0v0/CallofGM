import type { MapPoint } from "@cogm/shared";
import { Container, Graphics, Sprite, Text, type Texture } from "pixi.js";
import type { ResolvedColor } from "../engine/colors";
import type { PixelSize } from "./token-geometry";

export interface GhostState {
	topLeft: MapPoint;
	size: PixelSize;
	rotation: number;
	texture: Texture | null;
	/** 拖动者的席位色（服务端下发，已解析） */
	color: ResolvedColor;
	/** 拖动者名字 */
	label: string;
	gridSize: number;
}

const GHOST_Z_INDEX = 1_000_000_000;

/** 别人拖动 token 时的幽灵：半透明头像 + 席位色描边 + 拖动者名字 */
export class GhostView {
	readonly root = new Container({ label: "token-ghost" });
	private readonly body = new Container();
	private readonly fill = new Graphics();
	private readonly sprite = new Sprite();
	private readonly mask = new Graphics();
	private readonly ring = new Graphics();
	private readonly label: Text;
	private signature = "";

	constructor(
		private readonly fontFamily: string,
		textResolution: number,
	) {
		this.root.eventMode = "none";
		this.root.zIndex = GHOST_Z_INDEX;
		this.sprite.anchor.set(0.5);
		this.sprite.mask = this.mask;
		this.label = new Text({
			text: "",
			style: { fontFamily, fontWeight: "600", fill: 0xffffff },
		});
		this.label.resolution = textResolution;
		this.label.anchor.set(0.5, 0);
		this.body.addChild(this.fill, this.sprite, this.mask, this.ring);
		this.root.addChild(this.body, this.label);
	}

	render(state: GhostState): void {
		const { size, topLeft, color, texture } = state;
		this.root.position.set(topLeft.x, topLeft.y);
		this.body.position.set(size.width / 2, size.height / 2);
		this.body.rotation = (state.rotation * Math.PI) / 180;
		this.root.alpha = 0.75;
		const signature = `${size.width}|${size.height}|${color.color}|${texture ? texture.uid : 0}|${state.label}|${state.gridSize}`;
		if (signature === this.signature) {
			return;
		}
		this.signature = signature;
		const rx = size.width / 2;
		const ry = size.height / 2;
		const ringWidth = Math.max(3, state.gridSize * 0.05);
		this.mask.clear().ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2).fill(0xffffff);
		this.fill
			.clear()
			.ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2)
			.fill({ color: color.color, alpha: 0.35 });
		if (texture) {
			this.sprite.texture = texture;
			this.sprite.scale.set(
				Math.max(size.width / texture.width, size.height / texture.height),
			);
			this.sprite.alpha = 0.7;
			this.sprite.visible = true;
		} else {
			this.sprite.visible = false;
		}
		this.ring
			.clear()
			.ellipse(0, 0, rx - ringWidth / 2, ry - ringWidth / 2)
			.stroke({ width: ringWidth, color: color.color, alpha: 0.9 });
		this.label.text = state.label;
		this.label.style.fontSize = Math.max(12, Math.min(28, state.gridSize * 0.18));
		this.label.style.fill = color.color;
		this.label.position.set(size.width / 2, size.height + 4);
	}

	destroy(): void {
		this.root.destroy({ children: true });
	}
}
