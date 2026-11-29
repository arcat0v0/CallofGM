import { describe, expect, test } from "bun:test";
import { detectFileMimeType } from "@/platform/file-type";
import {
	type ByteRangeReader,
	bufferRangeReader,
	detectVideoMimeType,
	probeMp4Dimensions,
	probeVideoDimensions,
	probeWebmDimensions,
} from "@/platform/video-probe";
import {
	concatBytes,
	ebmlElement,
	mp4Box,
	mp4Ftyp,
	mp4LargeBox,
	mp4Trak,
	mp4Video,
	webmHeader,
	webmVideo,
} from "../helpers/media-fixtures";

/** 记录每次 Range 读取，用来证明解析器不会把整个视频读回来 */
function recordingReader(data: Uint8Array) {
	const inner = bufferRangeReader(data);
	const reads: Array<{ start: number; end: number }> = [];
	const reader: ByteRangeReader = {
		size: inner.size,
		read: (start, end) => {
			reads.push({ start, end });
			return inner.read(start, end);
		},
	};
	return { reader, reads };
}

describe("MP4 dimension probe", () => {
	test("reads tkhd width/height of the video track (version 0)", async () => {
		const data = mp4Video({ width: 1920, height: 1080 });
		expect(await probeMp4Dimensions(bufferRangeReader(data))).toEqual({
			width: 1920,
			height: 1080,
		});
	});

	test("reads 64-bit version 1 tkhd", async () => {
		const data = mp4Video({ width: 5120, height: 2880, version: 1 });
		expect(await probeVideoDimensions("video/mp4", bufferRangeReader(data))).toEqual({
			width: 5120,
			height: 2880,
		});
	});

	test("skips an audio track listed before the video track", async () => {
		const data = mp4Video({ width: 640, height: 360, audioFirst: true });
		expect(await probeMp4Dimensions(bufferRangeReader(data))).toEqual({
			width: 640,
			height: 360,
		});
	});

	test("swaps width and height for 90 and 270 degree rotation matrices", async () => {
		for (const rotate of [90, 270] as const) {
			const data = mp4Video({ width: 1920, height: 1080, rotate });
			expect(await probeMp4Dimensions(bufferRangeReader(data))).toEqual({
				width: 1080,
				height: 1920,
			});
		}
	});

	test("finds a trailing moov by ranged reads without loading mdat", async () => {
		const data = mp4Video({
			width: 800,
			height: 600,
			moovLast: true,
			mdatBytes: 1_000_000,
		});
		const { reader, reads } = recordingReader(data);
		expect(await probeMp4Dimensions(reader)).toEqual({ width: 800, height: 600 });
		// 只有 ftyp、mdat 的 box 头与 moov 本身被读取
		const totalRead = reads.reduce((sum, r) => sum + (r.end - r.start + 1), 0);
		expect(totalRead).toBeLessThan(2_000);
	});

	test("supports 64-bit box sizes for mdat", async () => {
		const moov = mp4Box("moov", mp4Trak({ handler: "vide", width: 320, height: 240 }));
		const data = concatBytes(
			mp4Ftyp(),
			mp4LargeBox("mdat", new Uint8Array(32)),
			moov,
		);
		expect(await probeMp4Dimensions(bufferRangeReader(data))).toEqual({
			width: 320,
			height: 240,
		});
	});

	test("returns null for audio-only, truncated and garbage input", async () => {
		const audioOnly = concatBytes(
			mp4Ftyp("M4A "),
			mp4Box("moov", mp4Trak({ handler: "soun", width: 0, height: 0 })),
		);
		expect(await probeMp4Dimensions(bufferRangeReader(audioOnly))).toBeNull();

		// moov 在文件尾部且被截断：读不出尺寸；moov 在前时尾部被截断不影响解析
		const full = mp4Video({ width: 1280, height: 720, moovLast: true });
		const truncated = full.subarray(0, full.length - 40);
		expect(await probeMp4Dimensions(bufferRangeReader(truncated))).toBeNull();

		const garbage = new Uint8Array(64).fill(0xab);
		expect(await probeVideoDimensions("video/mp4", bufferRangeReader(garbage))).toBeNull();
		expect(await probeMp4Dimensions(bufferRangeReader(new Uint8Array(0)))).toBeNull();
	});

	test("a reader that throws never escapes probeVideoDimensions", async () => {
		const failing: ByteRangeReader = {
			size: 1000,
			read: async () => {
				throw new Error("network down");
			},
		};
		expect(await probeVideoDimensions("video/mp4", failing)).toBeNull();
		expect(await probeVideoDimensions("video/webm", failing)).toBeNull();
	});
});

describe("WebM dimension probe", () => {
	test("reads PixelWidth/PixelHeight of the video track, not DisplayWidth", async () => {
		const data = webmVideo({ width: 1280, height: 720 });
		expect(await probeWebmDimensions(bufferRangeReader(data))).toEqual({
			width: 1280,
			height: 720,
		});
	});

	test("handles a live-style Segment with unknown size", async () => {
		const data = webmVideo({ width: 4096, height: 2304, unknownSizeSegment: true });
		expect(await probeVideoDimensions("video/webm", bufferRangeReader(data))).toEqual({
			width: 4096,
			height: 2304,
		});
	});

	test("returns null when no Tracks element precedes the first Cluster", async () => {
		const data = webmVideo({ width: 640, height: 480, clusterFirst: true });
		expect(await probeWebmDimensions(bufferRangeReader(data))).toBeNull();
	});

	test("returns null for truncated or non-EBML input", async () => {
		const data = webmVideo({ width: 640, height: 480 });
		expect(await probeWebmDimensions(bufferRangeReader(data.subarray(0, 40)))).toBeNull();
		expect(
			await probeWebmDimensions(bufferRangeReader(new Uint8Array(32).fill(7))),
		).toBeNull();
	});
});

describe("video magic-number detection", () => {
	test("recognises webm and mp4 containers", () => {
		expect(detectVideoMimeType(webmVideo({ width: 16, height: 16 }))).toBe(
			"video/webm",
		);
		expect(detectVideoMimeType(mp4Video({ width: 16, height: 16 }))).toBe(
			"video/mp4",
		);
		expect(
			detectVideoMimeType(mp4Video({ width: 16, height: 16, moovLast: true })),
		).toBe("video/mp4");
	});

	test("does not treat matroska, HEIC stills or random bytes as playable video", () => {
		expect(
			detectVideoMimeType(concatBytes(webmHeader("matroska"), ebmlElement(0x18538067))),
		).toBeNull();
		const heic = mp4Box(
			"ftyp",
			new TextEncoder().encode("heic"),
			new Uint8Array(4),
			new TextEncoder().encode("mif1"),
		);
		expect(detectVideoMimeType(heic)).toBeNull();
		expect(detectVideoMimeType(new Uint8Array(32).fill(0x41))).toBeNull();
		expect(detectVideoMimeType(new Uint8Array(0))).toBeNull();
	});

	test("generic sniffing still rejects video, so general purposes keep refusing it", () => {
		expect(detectFileMimeType(webmVideo({ width: 16, height: 16 }))).toBeNull();
		expect(detectFileMimeType(mp4Video({ width: 16, height: 16 }))).toBeNull();
	});
});
