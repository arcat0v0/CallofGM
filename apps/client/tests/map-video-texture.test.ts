import { expect, mock, spyOn, test } from "bun:test";
import { VideoSource } from "pixi.js";
import { loadVideoTexture } from "../src/features/map/engine/background/texture-loader";

test("视频纹理用已解码的尺寸初始化 Pixi 播放更新，并在销毁时停止更新", async () => {
	const video = document.createElement("video");
	const play = mock(async () => {});
	Object.defineProperties(video, {
		readyState: { value: 4 },
		videoWidth: { value: 720 },
		videoHeight: { value: 432 },
		play: { value: play },
		pause: { value: () => {} },
		load: { value: () => {} },
	});
	const createElement = document.createElement.bind(document);
	const create = spyOn(document, "createElement").mockImplementation((tag: string, options?: ElementCreationOptions) =>
		tag === "video" ? video : createElement(tag, options),
	);
	try {
		const loaded = await loadVideoTexture("/map.webm", { updateFps: 24 }, new AbortController().signal);
		const source = loaded.texture.source as VideoSource;
		expect(source.isReady).toBe(true);
		expect(loaded.texture.width).toBe(720);
		expect(loaded.texture.height).toBe(432);
		expect(play).toHaveBeenCalledTimes(1);
		loaded.dispose();
		expect(source.autoUpdate).toBe(false);
		expect(source.destroyed).toBe(true);
	} finally {
		create.mockRestore();
	}
});
