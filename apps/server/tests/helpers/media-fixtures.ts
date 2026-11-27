import sharp from "sharp";

/** 测试用素材：全部在内存里合成，保持体积很小 */

export async function makePng(
	width: number,
	height: number,
	background = "#3366aa",
): Promise<Uint8Array> {
	const buffer = await sharp({
		create: { width, height, channels: 3, background },
	})
		.png({ compressionLevel: 9 })
		.toBuffer();
	return new Uint8Array(buffer);
}

export async function makeJpegWithOrientation(
	width: number,
	height: number,
	orientation: number,
): Promise<Uint8Array> {
	const buffer = await sharp({
		create: { width, height, channels: 3, background: "#aa6633" },
	})
		.jpeg()
		.withMetadata({ orientation })
		.toBuffer();
	return new Uint8Array(buffer);
}

export async function makeWebp(width: number, height: number): Promise<Uint8Array> {
	const buffer = await sharp({
		create: { width, height, channels: 4, background: "#00ff0080" },
	})
		.webp()
		.toBuffer();
	return new Uint8Array(buffer);
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

const encoder = new TextEncoder();

// ---------------------------------------------------------------------------
// MP4
// ---------------------------------------------------------------------------

export function mp4Box(type: string, ...payload: Uint8Array[]): Uint8Array {
	const body = concatBytes(...payload);
	const out = new Uint8Array(8 + body.length);
	new DataView(out.buffer).setUint32(0, out.length, false);
	out.set(encoder.encode(type), 4);
	out.set(body, 8);
	return out;
}

/** 64 位 largesize 形式的 box（size 字段为 1） */
export function mp4LargeBox(type: string, ...payload: Uint8Array[]): Uint8Array {
	const body = concatBytes(...payload);
	const out = new Uint8Array(16 + body.length);
	const view = new DataView(out.buffer);
	view.setUint32(0, 1, false);
	out.set(encoder.encode(type), 4);
	view.setUint32(8, 0, false);
	view.setUint32(12, out.length, false);
	out.set(body, 16);
	return out;
}

export function mp4Ftyp(brand = "isom"): Uint8Array {
	return mp4Box("ftyp", encoder.encode(brand), new Uint8Array(4), encoder.encode("isomavc1"));
}

function tkhd(options: {
	width: number;
	height: number;
	version: 0 | 1;
	rotate: 0 | 90 | 270;
}): Uint8Array {
	const isV1 = options.version === 1;
	const payload = new Uint8Array(isV1 ? 96 : 84);
	const view = new DataView(payload.buffer);
	payload[0] = options.version;
	const matrixOffset = isV1 ? 52 : 40;
	const sizeOffset = isV1 ? 88 : 76;
	const one = 0x1_0000;
	let a = one;
	let b = 0;
	let c = 0;
	let d = one;
	if (options.rotate === 90) {
		[a, b, c, d] = [0, one, -one, 0];
	} else if (options.rotate === 270) {
		[a, b, c, d] = [0, -one, one, 0];
	}
	view.setInt32(matrixOffset, a, false);
	view.setInt32(matrixOffset + 4, b, false);
	view.setInt32(matrixOffset + 12, c, false);
	view.setInt32(matrixOffset + 16, d, false);
	view.setInt32(matrixOffset + 32, 0x4000_0000, false);
	view.setUint32(sizeOffset, options.width * one, false);
	view.setUint32(sizeOffset + 4, options.height * one, false);
	return mp4Box("tkhd", payload);
}

function hdlr(handler: "vide" | "soun"): Uint8Array {
	const payload = new Uint8Array(25);
	payload.set(encoder.encode(handler), 8);
	return mp4Box("hdlr", payload);
}

export function mp4Trak(options: {
	handler: "vide" | "soun";
	width: number;
	height: number;
	version?: 0 | 1;
	rotate?: 0 | 90 | 270;
}): Uint8Array {
	return mp4Box(
		"trak",
		tkhd({
			width: options.width,
			height: options.height,
			version: options.version ?? 0,
			rotate: options.rotate ?? 0,
		}),
		mp4Box("mdia", hdlr(options.handler)),
	);
}

export function mp4Video(options: {
	width: number;
	height: number;
	version?: 0 | 1;
	rotate?: 0 | 90 | 270;
	/** 先放音轨，验证按 hdlr=vide 选轨 */
	audioFirst?: boolean;
	/** moov 放文件末尾（常见于未 faststart 的录屏） */
	moovLast?: boolean;
	mdatBytes?: number;
}): Uint8Array {
	const video = mp4Trak({ handler: "vide", ...options });
	const audio = mp4Trak({ handler: "soun", width: 0, height: 0 });
	const moov = mp4Box("moov", ...(options.audioFirst ? [audio, video] : [video, audio]));
	const mdat = mp4Box("mdat", new Uint8Array(options.mdatBytes ?? 64));
	return options.moovLast
		? concatBytes(mp4Ftyp(), mdat, moov)
		: concatBytes(mp4Ftyp(), moov, mdat);
}

// ---------------------------------------------------------------------------
// WebM（EBML）
// ---------------------------------------------------------------------------

function ebmlId(id: number): Uint8Array {
	const bytes: number[] = [];
	let value = id;
	while (value > 0) {
		bytes.unshift(value & 0xff);
		value = Math.floor(value / 256);
	}
	return new Uint8Array(bytes);
}

function ebmlSize(size: number): Uint8Array {
	for (let length = 1; length <= 8; length += 1) {
		if (size < 2 ** (7 * length) - 1) {
			const out = new Uint8Array(length);
			let value = size;
			for (let i = length - 1; i >= 0; i -= 1) {
				out[i] = value % 256;
				value = Math.floor(value / 256);
			}
			out[0] = (out[0] ?? 0) | (0x80 >> (length - 1));
			return out;
		}
	}
	throw new Error("EBML element too large for the test encoder");
}

export function ebmlElement(id: number, ...payload: Uint8Array[]): Uint8Array {
	const body = concatBytes(...payload);
	return concatBytes(ebmlId(id), ebmlSize(body.length), body);
}

/** 大小未知（全 1）的元素头，用于直播式 Segment */
export function ebmlUnknownSizeElement(id: number, ...payload: Uint8Array[]): Uint8Array {
	return concatBytes(
		ebmlId(id),
		new Uint8Array([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
		...payload,
	);
}

function ebmlUint(id: number, value: number): Uint8Array {
	const bytes: number[] = [];
	let rest = value;
	do {
		bytes.unshift(rest % 256);
		rest = Math.floor(rest / 256);
	} while (rest > 0);
	return ebmlElement(id, new Uint8Array(bytes));
}

export function webmHeader(docType = "webm"): Uint8Array {
	return ebmlElement(
		0x1a45dfa3,
		ebmlUint(0x4286, 1),
		ebmlElement(0x4282, encoder.encode(docType)),
	);
}

function webmTrackEntry(type: 1 | 2, number: number, size?: { width: number; height: number }) {
	return ebmlElement(
		0xae,
		ebmlUint(0xd7, number),
		ebmlUint(0x83, type),
		...(size
			? [
					ebmlElement(
						0xe0,
						// 先放 Display*，确认读的是 PixelWidth/PixelHeight
						ebmlUint(0x54b0, 1),
						ebmlUint(0xb0, size.width),
						ebmlUint(0xba, size.height),
					),
				]
			: [ebmlElement(0xe1, ebmlUint(0xb5, 48_000))]),
	);
}

export function webmVideo(options: {
	width: number;
	height: number;
	docType?: string;
	unknownSizeSegment?: boolean;
	/** 在 Tracks 之前塞一个 Cluster（异常文件），应读不出尺寸 */
	clusterFirst?: boolean;
}): Uint8Array {
	const info = ebmlElement(0x1549a966, ebmlUint(0x2ad7b1, 1_000_000));
	const tracks = ebmlElement(
		0x1654ae6b,
		webmTrackEntry(2, 1),
		webmTrackEntry(1, 2, { width: options.width, height: options.height }),
	);
	const cluster = ebmlElement(0x1f43b675, ebmlUint(0xe7, 0), new Uint8Array(32));
	const children = options.clusterFirst
		? [info, cluster, tracks]
		: [info, tracks, cluster];
	const segment = options.unknownSizeSegment
		? ebmlUnknownSizeElement(0x18538067, ...children)
		: ebmlElement(0x18538067, ...children);
	return concatBytes(webmHeader(options.docType), segment);
}
