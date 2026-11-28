import { GlProgram, Mesh, MeshGeometry, Shader, Texture } from "pixi.js";
import type { Rect } from "../engine/view";
import type { LightSource } from "./light-model";

const vertex = `
in vec2 aPosition;
in vec2 aUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
out vec2 vUV;
void main() {
	vUV = aUV;
	gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

const emission = `
in vec2 vUV;
out vec4 finalColor;
uniform vec3 uTone;
uniform vec4 uShape;
uniform vec3 uMotion;

void main() {
	float t = uMotion.x * uMotion.y;
	float mode = uShape.z;
	float intensity = uShape.w;
	float d = length(vUV);
	float gain = 1.0;
	vec3 tone = uTone;
	if (uMotion.z > 0.0 && mode > 0.0) {
		if (uMotion.z < 1.5) {
			// Medium: a single oscillator retains each preset's characteristic cadence.
			gain += 0.17 * intensity * sin(t * (1.0 + mode * 0.65) - d * mode);
			if (mode == 3.0) tone *= 0.78 + 0.22 * cos(t + vec3(0., 2.09, 4.19));
		} else if (mode == 1.0) {
			gain += intensity * (0.22 * sin(13.1*t) + 0.11 * sin(22.*t) + 0.07 * sin(37.*t));
		} else if (mode == 2.0) {
			gain += intensity * 0.38 * sin(3.8*t);
		} else if (mode == 3.0) {
			tone = mix(tone, 0.64 + 0.36 * cos(t * 3.0 + vec3(0., 2.09, 4.19)), intensity);
		} else if (mode == 4.0) {
			gain += intensity * 0.42 * sin(d * 19.0 - t * 7.0);
		} else if (mode == 5.0) {
			float wisps = sin(vUV.x*15. + vUV.y*11. + t*2.) * cos(vUV.x*8. - vUV.y*13. + t);
			gain += intensity * (0.26*wisps + 0.16*sin(d*13. - t*1.7));
		} else if (mode == 6.0) {
			float ray = cos(atan(vUV.y + 1e-5, vUV.x + 1e-5) * 11.0 - t * 5.0);
			gain += intensity * d * (pow(max(0., ray), 3.) - 0.25) * 0.8;
		} else if (mode == 7.0) {
			float curl = sin(vUV.y*19. + sin(vUV.x*16. + t*3.) - t*12.);
			gain += intensity * (0.25*curl + 0.18*sin(t*15.0));
			tone = mix(tone, tone * vec3(1., 0.65, 0.4), intensity * (0.5 + 0.5*curl));
		} else {
			gain += intensity * (0.31*sin(t*3.2 + d*12.) + 0.2*sin(t*1.7 - vUV.y*7.));
			tone = mix(tone, tone * vec3(0.66, 0.86, 1.), intensity);
		}
	}
	float edge = min(uShape.x, 0.94);
	float halo = 0.45 * (1.0 - smoothstep(edge, 1.0, d));
	float core = uShape.x > 0.0 ? 0.55 * (1.0 - smoothstep(edge * 0.85, edge + 0.06, d)) : 0.0;
	float power = clamp(uShape.y * (halo + core) * gain, 0., 1.);
	finalColor = vec4(tone * power, power);
}`;

const composite = `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uPositive;
uniform sampler2D uNegative;
uniform sampler2D uPerception;
uniform float uAmbient;
void main() {
	vec4 p = texture(uPositive, vUV);
	float n = texture(uNegative, vUV).a;
	vec2 vision = texture(uPerception, vUV).rg;
	float light = max(0.035, mix(uAmbient, 1.0, clamp(p.a, 0.0, 1.0)) * (1.0 - n));
	if (n < 0.01 && vision.r > 0.0) light = mix(light, max(light, p.a > 0.02 ? 1.0 : 0.48), vision.r);
	if (vision.g > 0.0) light = mix(light, max(light, 0.92), vision.g);
	vec3 color = clamp(p.rgb / max(0.001, p.a), 0.0, 1.0);
	vec3 tone = mix(vec3(1.0), color, min(p.a * 0.56, 0.56));
	finalColor = vec4(light * tone, 1.0);
}`;

interface LightParams {
	uTone: Float32Array;
	uShape: Float32Array;
	uMotion: Float32Array;
}

export type LightingMesh = Mesh<MeshGeometry, Shader>;

export function makeLightMesh(source: LightSource): { mesh: LightingMesh; params: LightParams } {
	const coords = Float32Array.from([source.origin.x, source.origin.y, ...source.flat]);
	const uv = coords.map((value, i) => (value - (i % 2 === 0 ? source.origin.x : source.origin.y)) / source.radius);
	const indices = new Uint32Array(source.points.length * 3);
	for (let i = 0; i < source.points.length; i++) {
		indices.set([0, i + 1, (i + 1) % source.points.length + 1], i * 3);
	}
	const color = Number.parseInt(source.color.slice(1), 16);
	const shader = new Shader({
		glProgram: GlProgram.from({ vertex, fragment: emission }),
		resources: { lightParams: {
			uTone: { value: new Float32Array([(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255]), type: "vec3<f32>" },
			uShape: { value: new Float32Array([source.bright / source.radius, source.power, source.animation, source.intensity]), type: "vec4<f32>" },
			uMotion: { value: new Float32Array([0, source.speed, 0]), type: "vec3<f32>" },
		} },
	});
	const mesh = new Mesh({ geometry: new MeshGeometry({ positions: coords, uvs: uv, indices }), shader });
	mesh.blendMode = "add";
	return { mesh, params: shader.resources.lightParams.uniforms };
}

export function makeCompositeMesh(rect: Rect): LightingMesh {
	const { x, y, width, height } = rect;
	const shader = new Shader({
		glProgram: GlProgram.from({ vertex, fragment: composite }),
		resources: {
			uPositive: Texture.EMPTY.source,
			uNegative: Texture.EMPTY.source,
			uPerception: Texture.EMPTY.source,
			sceneParams: { uAmbient: { value: 1, type: "f32" } },
		},
	});
	const mesh = new Mesh({
		geometry: new MeshGeometry({
			positions: new Float32Array([x, y, x + width, y, x + width, y + height, x, y + height]),
			uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
		}),
		shader,
	});
	mesh.eventMode = "none";
	mesh.blendMode = "multiply";
	return mesh;
}

export function destroyLightMesh(mesh: LightingMesh): void {
	mesh.geometry.destroy();
	mesh.shader?.destroy();
	mesh.destroy();
}
