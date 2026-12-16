import { describe, expect, test } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import {
	getTrackCover,
	resolveTrackCoverSrc,
	TrackCover,
} from "../src/components/shared/track-cover";
import { SceneAudioStatus } from "../src/features/session-stage/scene-audio-status";

describe("TrackCover helpers", () => {
	test("resolveTrackCoverSrc prefers local coverAssetId over remote coverUrl", () => {
		expect(
			resolveTrackCoverSrc({
				coverAssetId: "cover-123",
				coverUrl: "https://p1.music.126.net/example.jpg",
			}),
		).toBe("/api/v1/media/cover-123");
		expect(
			resolveTrackCoverSrc({
				coverAssetId: null,
				coverUrl: "  https://p1.music.126.net/example.jpg  ",
			}),
		).toBe("https://p1.music.126.net/example.jpg");
		expect(resolveTrackCoverSrc({ coverAssetId: "", coverUrl: "   " })).toBe(
			null,
		);
		expect(resolveTrackCoverSrc(null)).toBe(null);
	});

	test("getTrackCover safely extracts cover fields from arbitrary track objects", () => {
		expect(getTrackCover(null)).toEqual({ coverAssetId: null, coverUrl: null });
		expect(getTrackCover({ id: "t1", name: "No Cover" })).toEqual({
			coverAssetId: null,
			coverUrl: null,
		});
		expect(
			getTrackCover({
				id: "t2",
				coverAssetId: "asset-9",
				coverUrl: "https://cdn.example.com/art.jpg",
			}),
		).toEqual({
			coverAssetId: "asset-9",
			coverUrl: "https://cdn.example.com/art.jpg",
		});
	});
});

describe("TrackCover component", () => {
	test("renders neutral elevated placeholder when no cover is provided", () => {
		const view = render(<TrackCover size="lg" playing />);
		const root = view.container.querySelector('[data-slot="track-cover"]');
		expect(root).toBeTruthy();
		expect(root?.getAttribute("data-has-image")).toBe("false");
		expect(root?.getAttribute("data-playing")).toBe("true");
		expect(root?.className).toContain("bg-md-surface-container-highest");
		expect(root?.className).not.toContain("bg-md-tertiary-container");
		expect(root?.className).not.toContain("bg-accent-soft");
		expect(view.container.querySelector("img")).toBeNull();
	});

	test("renders cover image with no-referrer and lazy loading", () => {
		const view = render(
			<TrackCover
				size="md"
				coverUrl="https://p1.music.126.net/cover.jpg"
				alt="雨夜车站"
			/>,
		);
		const img = view.getByRole("img", { name: "雨夜车站" });
		expect(img.getAttribute("src")).toBe("https://p1.music.126.net/cover.jpg");
		expect(img.getAttribute("referrerpolicy")).toBe("no-referrer");
		expect(img.getAttribute("loading")).toBe("lazy");
	});

	test("falls back to neutral placeholder on image error and resets when src changes", () => {
		const view = render(
			<TrackCover coverUrl="https://broken.example.com/missing.jpg" />,
		);
		const root = view.container.querySelector('[data-slot="track-cover"]');
		const brokenImg = view.container.querySelector("img");
		expect(brokenImg).toBeTruthy();
		expect(root?.getAttribute("data-has-image")).toBe("true");

		if (!brokenImg) throw new Error("Expected cover image");
		fireEvent.error(brokenImg);

		expect(root?.getAttribute("data-has-image")).toBe("false");
		expect(view.container.querySelector("img")).toBeNull();

		view.rerender(<TrackCover coverAssetId="asset-recovered" />);
		const recoveredImg = view.container.querySelector("img");
		expect(recoveredImg).toBeTruthy();
		expect(recoveredImg?.getAttribute("src")).toBe(
			"/api/v1/media/asset-recovered",
		);
		expect(root?.getAttribute("data-has-image")).toBe("true");
	});

	test("SceneAudioStatus shows circular TrackCover when cover is provided", () => {
		const view = render(
			<SceneAudioStatus
				trackName="雨夜车站"
				coverUrl="https://p1.music.126.net/stage.jpg"
				playing
			/>,
		);
		const cover = view.container.querySelector('[data-slot="track-cover"]');
		expect(cover).toBeTruthy();
		expect(cover?.className).toContain("rounded-full");
		const img = view.container.querySelector("img");
		expect(img?.getAttribute("src")).toBe("https://p1.music.126.net/stage.jpg");
	});
});
