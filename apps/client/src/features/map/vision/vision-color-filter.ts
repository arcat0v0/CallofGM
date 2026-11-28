import { Filter, GlProgram, Rectangle, Texture } from "pixi.js";
import type { MapEngine } from "../engine/map-engine";

const vertex = `
in vec2 aPosition;
out vec2 vInput;
out vec2 vScreen;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform vec4 uInputSize;
void main() {
	vScreen = aPosition * uOutputFrame.zw + uOutputFrame.xy;
	gl_Position = vec4(vScreen.x * 2.0 / uOutputTexture.x - 1.0,
		vScreen.y * 2.0 * uOutputTexture.z / uOutputTexture.y - uOutputTexture.z, 0.0, 1.0);
	vInput = aPosition * uOutputFrame.zw * uInputSize.zw;
}
`;

const fragment = `
in vec2 vInput;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform sampler2D uGray;
uniform vec4 uRegion;
void main() {
	vec4 scene = texture(uTexture, vInput);
	vec2 uv = (vScreen - uRegion.xy) * uRegion.zw;
	float amount = 0.0;
	if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0))))
		amount = texture(uGray, uv).a;
	float gray = dot(scene.rgb, vec3(0.2126, 0.7152, 0.0722));
	finalColor = vec4(mix(scene.rgb, vec3(gray), amount), scene.a);
}
`;

export class VisionColorFilter {
	private readonly region = new Float32Array(4);
	private readonly filter = new Filter({
		glProgram: GlProgram.from({ vertex, fragment }),
		resources: {
			uGray: Texture.EMPTY.source,
			visionParams: { uRegion: { value: this.region, type: "vec4<f32>" } },
		},
	});

	constructor(private readonly engine: MapEngine) {}

	set(texture?: Texture): void {
		const { viewport } = this.engine.pixi;
		const other = (viewport.filters ?? []).filter((filter) => filter !== this.filter);
		this.filter.resources.uGray = (texture ?? Texture.EMPTY).source;
		viewport.filters = texture ? [...other, this.filter] : other;
		if (texture) this.update();
	}

	update(): void {
		const { app, viewport } = this.engine.pixi;
		if (!viewport.filters?.includes(this.filter)) return;
		const { width, height } = this.engine.canvasBounds;
		const origin = viewport.toScreen(0, 0);
		const scale = viewport.scaled;
		this.region.set([origin.x, origin.y, 1 / (width * scale), 1 / (height * scale)]);
		// Pixi transforms the filter area from viewport-local coordinates.
		const corner = viewport.toWorld(0, 0);
		viewport.filterArea = new Rectangle(corner.x, corner.y, app.screen.width / scale, app.screen.height / scale);
		this.filter.resources.visionParams.update();
	}

	destroy(): void {
		this.set();
		this.filter.destroy();
	}
}
