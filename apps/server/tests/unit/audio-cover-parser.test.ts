import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import {
	extractEmbeddedCover,
	SharpAudioCoverSanitizer,
} from "@/modules/media";

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
	const total = chunks.reduce((sum, c) => sum + c.length, 0);
	const out = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

function ascii(text: string): Uint8Array {
	return new TextEncoder().encode(text);
}

function u32be(n: number): Uint8Array {
	const b = new Uint8Array(4);
	new DataView(b.buffer).setUint32(0, n, false);
	return b;
}

function u32le(n: number): Uint8Array {
	const b = new Uint8Array(4);
	new DataView(b.buffer).setUint32(0, n, true);
	return b;
}

function u24be(n: number): Uint8Array {
	return new Uint8Array([(n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}

function synchsafe32(n: number): Uint8Array {
	return new Uint8Array([
		(n >>> 21) & 0x7f,
		(n >>> 14) & 0x7f,
		(n >>> 7) & 0x7f,
		n & 0x7f,
	]);
}

function buildId3v23ApicFrame(
	mime: string,
	pictureType: number,
	imageBytes: Uint8Array,
): Uint8Array {
	const payload = concatBytes(
		new Uint8Array([0x00]), // ISO-8859-1
		ascii(mime),
		new Uint8Array([0x00]),
		new Uint8Array([pictureType]),
		new Uint8Array([0x00]), // empty description
		imageBytes,
	);
	return concatBytes(
		ascii("APIC"),
		u32be(payload.length),
		new Uint8Array([0x00, 0x00]),
		payload,
	);
}

function buildId3v23(frames: Uint8Array[]): Uint8Array {
	const body = concatBytes(...frames);
	return concatBytes(
		ascii("ID3"),
		new Uint8Array([3, 0, 0]),
		synchsafe32(body.length),
		body,
		new Uint8Array([0xff, 0xfb, 0x90, 0x00]), // MP3 sync
	);
}

function buildFlacPictureBlock(
	pictureType: number,
	mime: string,
	imageBytes: Uint8Array,
): Uint8Array {
	const mimeBytes = ascii(mime);
	return concatBytes(
		u32be(pictureType),
		u32be(mimeBytes.length),
		mimeBytes,
		u32be(0), // description len
		u32be(16), // width
		u32be(16), // height
		u32be(24), // depth
		u32be(0), // colors
		u32be(imageBytes.length),
		imageBytes,
	);
}

function buildFlac(blocks: Array<{ type: number; data: Uint8Array }>): Uint8Array {
	const encoded = blocks.map((block, index) => {
		const isLast = index === blocks.length - 1 ? 0x80 : 0x00;
		return concatBytes(
			new Uint8Array([isLast | (block.type & 0x7f)]),
			u24be(block.data.length),
			block.data,
		);
	});
	return concatBytes(ascii("fLaC"), ...encoded);
}

function mp4Box(type: string, payload: Uint8Array): Uint8Array {
	return concatBytes(u32be(8 + payload.length), ascii(type), payload);
}

function buildMp4WithCover(dataType: number, imageBytes: Uint8Array): Uint8Array {
	const ftyp = mp4Box("ftyp", concatBytes(ascii("M4A "), u32be(0), ascii("M4A ")));
	const dataAtom = mp4Box(
		"data",
		concatBytes(u32be(dataType), u32be(0), imageBytes),
	);
	const covr = mp4Box("covr", dataAtom);
	const ilst = mp4Box("ilst", covr);
	const meta = mp4Box("meta", concatBytes(new Uint8Array([0, 0, 0, 0]), ilst));
	const udta = mp4Box("udta", meta);
	const moov = mp4Box("moov", udta);
	return concatBytes(ftyp, moov);
}

function buildOggPage(packet: Uint8Array, seq: number): Uint8Array {
	const segments: number[] = [];
	let remaining = packet.length;
	while (remaining >= 255) {
		segments.push(255);
		remaining -= 255;
	}
	segments.push(remaining);
	const header = new Uint8Array(27 + segments.length);
	header.set(ascii("OggS"), 0);
	header[4] = 0; // version
	header[5] = seq === 0 ? 0x02 : 0x00;
	new DataView(header.buffer).setUint32(18, seq, true);
	header[26] = segments.length;
	for (let i = 0; i < segments.length; i += 1) {
		header[27 + i] = segments[i]!;
	}
	return concatBytes(header, packet);
}

function buildOggWithPicture(
	magic: Uint8Array,
	pictureBlock: Uint8Array,
): Uint8Array {
	const b64 = Buffer.from(pictureBlock).toString("base64");
	const comment = ascii(`METADATA_BLOCK_PICTURE=${b64}`);
	const vendor = ascii("cogm-test");
	const commentPacket = concatBytes(
		magic,
		u32le(vendor.length),
		vendor,
		u32le(1),
		u32le(comment.length),
		comment,
	);
	const idPacket = ascii("OpusHead\x01\x02");
	return concatBytes(
		buildOggPage(idPacket, 0),
		buildOggPage(commentPacket, 1),
	);
}

describe("embedded audio cover parser", () => {
	const samplePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
	const sampleJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 4, 5, 6]);

	test("extracts ID3v2.3 APIC and prefers front cover (0x03)", () => {
		const mp3 = buildId3v23([
			buildId3v23ApicFrame("image/jpeg", 0x04, sampleJpg), // back cover
			buildId3v23ApicFrame("image/png", 0x03, samplePng), // front cover
		]);
		expect(extractEmbeddedCover(mp3)).toEqual(samplePng);
	});

	test("extracts ID3v2.4 APIC with synchsafe size, data length indicator, and unsync", () => {
		// Unsync'd payload: 0xFF 0x00 -> 0xFF
		const rawPayload = concatBytes(
			new Uint8Array([0x00]),
			ascii("image/jpeg"),
			new Uint8Array([0x00, 0x03, 0x00]),
			new Uint8Array([0xff, 0x00, 0xd8, 0xff, 0x00, 0xe0]),
		);
		const framePayload = concatBytes(synchsafe32(rawPayload.length), rawPayload);
		const frame = concatBytes(
			ascii("APIC"),
			synchsafe32(framePayload.length),
			new Uint8Array([0x00, 0x03]), // unsync (0x02) + data length indicator (0x01)
			framePayload,
		);
		const mp3 = concatBytes(
			ascii("ID3"),
			new Uint8Array([4, 0, 0]),
			synchsafe32(frame.length),
			frame,
		);
		expect(extractEmbeddedCover(mp3)).toEqual(
			new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
		);
	});

	test("extracts ID3v2.2 PIC frame", () => {
		const picPayload = concatBytes(
			new Uint8Array([0x00]),
			ascii("PNG"),
			new Uint8Array([0x03, 0x00]),
			samplePng,
		);
		const frame = concatBytes(ascii("PIC"), u24be(picPayload.length), picPayload);
		const mp3 = concatBytes(
			ascii("ID3"),
			new Uint8Array([2, 0, 0]),
			synchsafe32(frame.length),
			frame,
		);
		expect(extractEmbeddedCover(mp3)).toEqual(samplePng);
	});

	test("extracts FLAC METADATA_BLOCK_PICTURE preferring front cover", () => {
		const flac = buildFlac([
			{ type: 0, data: new Uint8Array(34) }, // STREAMINFO
			{ type: 6, data: buildFlacPictureBlock(4, "image/jpeg", sampleJpg) },
			{ type: 6, data: buildFlacPictureBlock(3, "image/png", samplePng) },
		]);
		expect(extractEmbeddedCover(flac)).toEqual(samplePng);
	});

	test("extracts MP4/M4A covr data atom", () => {
		const m4a = buildMp4WithCover(14, samplePng);
		expect(extractEmbeddedCover(m4a)).toEqual(samplePng);
	});

	test("extracts Ogg Vorbis and Ogg Opus METADATA_BLOCK_PICTURE comments", () => {
		const pic = buildFlacPictureBlock(3, "image/png", samplePng);
		const vorbis = buildOggWithPicture(
			concatBytes(new Uint8Array([0x03]), ascii("vorbis")),
			pic,
		);
		expect(extractEmbeddedCover(vorbis)).toEqual(samplePng);

		const opus = buildOggWithPicture(ascii("OpusTags"), pic);
		expect(extractEmbeddedCover(opus)).toEqual(samplePng);
	});

	test("returns null gracefully for audio without cover or malformed bytes", () => {
		expect(extractEmbeddedCover(new Uint8Array([]))).toBeNull();
		expect(extractEmbeddedCover(new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3, 4]))).toBeNull();
		expect(extractEmbeddedCover(ascii("ID3\x03\x00\x00\x00\x00\x00\x04APIC"))).toBeNull();
		expect(extractEmbeddedCover(ascii("fLaC\x86\x00\x00\x02\x00\x00"))).toBeNull();
		expect(extractEmbeddedCover(ascii("OggS\x00\x00\x00\x00"))).toBeNull();
	});
});

describe("sharp audio cover sanitizer", () => {
	const sanitizer = new SharpAudioCoverSanitizer();

	test("resizes oversized images to <= 512x512 WebP and rejects invalid buffers", async () => {
		const largePng = await sharp({
			create: {
				width: 1024,
				height: 768,
				channels: 3,
				background: { r: 120, g: 40, b: 180 },
			},
		})
			.png()
			.toBuffer();

		const sanitized = await sanitizer.sanitize(
			new Uint8Array(largePng.buffer, largePng.byteOffset, largePng.byteLength),
		);
		expect(sanitized).not.toBeNull();
		const meta = await sharp(sanitized!).metadata();
		expect(meta.format).toBe("webp");
		expect(meta.width).toBe(512);
		expect(meta.height).toBe(384);

		expect(await sanitizer.sanitize(new Uint8Array([1, 2, 3, 4]))).toBeNull();
	});
});
