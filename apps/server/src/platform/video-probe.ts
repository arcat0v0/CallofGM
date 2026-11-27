/**
 * 视频容器头解析（纯 TS，无 ffmpeg）：只读尺寸，不解码。
 *
 * - MP4 / MOV：遍历顶层 box 找到 `moov`，在其中取第一条 `hdlr = vide` 轨道的 `tkhd` 宽高
 *   （16.16 定点；矩阵为 90/270 度旋转时交换宽高）。
 * - WebM / Matroska：EBML 解析 Segment → Tracks → TrackEntry → Video 的 PixelWidth / PixelHeight。
 *
 * 读取走 `ByteRangeReader`，本地上传传整块内存，OSS 直传只需按需 Range 读取，
 * 不必把 200MB 视频整个拉回服务器。解析失败一律返回 null，由调用方决定降级。
 */

export interface ByteRangeReader {
	readonly size: number;
	/** 读取 [start, endInclusive]；越界部分被截断 */
	read(start: number, endInclusive: number): Promise<Uint8Array>;
}

export interface VideoDimensions {
	width: number;
	height: number;
}

export function bufferRangeReader(data: Uint8Array): ByteRangeReader {
	return {
		size: data.length,
		read: async (start, endInclusive) =>
			data.subarray(
				Math.max(0, start),
				Math.min(endInclusive, data.length - 1) + 1,
			),
	};
}

const TWO_POW_32 = 0x1_0000_0000;

function asciiAt(data: Uint8Array, start: number, end: number): string {
	let out = "";
	for (let i = start; i < end && i < data.length; i += 1) {
		out += String.fromCharCode(data[i] ?? 0);
	}
	return out;
}

function viewOf(data: Uint8Array): DataView {
	return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

// ---------------------------------------------------------------------------
// MP4 / MOV
// ---------------------------------------------------------------------------

const MP4_MAX_TOP_LEVEL_BOXES = 256;
/** 长视频的 moov 也远小于此值；超过视为异常不解析 */
const MP4_MAX_MOOV_BYTES = 32 * 1024 * 1024;
const MP4_MAX_BOX_DEPTH = 8;
const MP4_MAX_CHILD_BOXES = 4096;

interface Mp4Box {
	type: string;
	payloadStart: number;
	end: number;
}

function* iterateMp4Boxes(
	data: Uint8Array,
	start: number,
	end: number,
): Generator<Mp4Box> {
	const view = viewOf(data);
	let offset = start;
	let count = 0;
	while (offset + 8 <= end && count < MP4_MAX_CHILD_BOXES) {
		count += 1;
		let size = view.getUint32(offset, false);
		const type = asciiAt(data, offset + 4, offset + 8);
		let headerSize = 8;
		if (size === 1) {
			if (offset + 16 > end) return;
			size =
				view.getUint32(offset + 8, false) * TWO_POW_32 +
				view.getUint32(offset + 12, false);
			headerSize = 16;
		} else if (size === 0) {
			size = end - offset;
		}
		if (size < headerSize || offset + size > end) return;
		yield { type, payloadStart: offset + headerSize, end: offset + size };
		offset += size;
	}
}

/** 解析 tkhd 的显示宽高，应用旋转矩阵（90/270 度时交换） */
function readTkhd(data: Uint8Array, box: Mp4Box): VideoDimensions | null {
	const view = viewOf(data);
	const p = box.payloadStart;
	if (p + 4 > box.end) return null;
	const version = data[p] ?? 0;
	// 矩阵 a b u c d v x y w 各 4 字节，起点与宽高偏移随 version 变化
	const matrixOffset = p + (version === 1 ? 52 : 40);
	const sizeOffset = p + (version === 1 ? 88 : 76);
	if (version > 1 || sizeOffset + 8 > box.end) return null;
	let width = Math.round(view.getUint32(sizeOffset, false) / 0x1_0000);
	let height = Math.round(view.getUint32(sizeOffset + 4, false) / 0x1_0000);
	const a = view.getInt32(matrixOffset, false);
	const b = view.getInt32(matrixOffset + 4, false);
	const c = view.getInt32(matrixOffset + 12, false);
	const d = view.getInt32(matrixOffset + 16, false);
	if (a === 0 && d === 0 && b !== 0 && c !== 0) {
		[width, height] = [height, width];
	}
	return width > 0 && height > 0 ? { width, height } : null;
}

function readTrakDimensions(
	data: Uint8Array,
	trak: Mp4Box,
	depth: number,
): VideoDimensions | null {
	if (depth > MP4_MAX_BOX_DEPTH) return null;
	let dimensions: VideoDimensions | null = null;
	let isVideo = false;
	for (const child of iterateMp4Boxes(data, trak.payloadStart, trak.end)) {
		if (child.type === "tkhd") {
			dimensions = readTkhd(data, child);
		} else if (child.type === "mdia") {
			for (const inner of iterateMp4Boxes(data, child.payloadStart, child.end)) {
				// hdlr 负载：version/flags(4) + pre_defined(4) + handler_type(4)
				if (inner.type === "hdlr" && inner.payloadStart + 12 <= inner.end) {
					isVideo =
						asciiAt(data, inner.payloadStart + 8, inner.payloadStart + 12) ===
						"vide";
				}
			}
		}
	}
	return isVideo ? dimensions : null;
}

function findVideoTrackDimensions(moovPayload: Uint8Array): VideoDimensions | null {
	for (const box of iterateMp4Boxes(moovPayload, 0, moovPayload.length)) {
		if (box.type !== "trak") continue;
		const dimensions = readTrakDimensions(moovPayload, box, 0);
		if (dimensions) return dimensions;
	}
	return null;
}

export async function probeMp4Dimensions(
	reader: ByteRangeReader,
): Promise<VideoDimensions | null> {
	let offset = 0;
	for (
		let boxes = 0;
		boxes < MP4_MAX_TOP_LEVEL_BOXES && offset + 8 <= reader.size;
		boxes += 1
	) {
		const head = await reader.read(
			offset,
			Math.min(offset + 15, reader.size - 1),
		);
		if (head.length < 8) return null;
		const view = viewOf(head);
		let size = view.getUint32(0, false);
		const type = asciiAt(head, 4, 8);
		let headerSize = 8;
		if (size === 1) {
			if (head.length < 16) return null;
			size = view.getUint32(8, false) * TWO_POW_32 + view.getUint32(12, false);
			headerSize = 16;
		} else if (size === 0) {
			size = reader.size - offset;
		}
		if (size < headerSize || offset + size > reader.size) return null;
		if (type === "moov") {
			if (size - headerSize > MP4_MAX_MOOV_BYTES) return null;
			const payload = await reader.read(
				offset + headerSize,
				offset + size - 1,
			);
			return findVideoTrackDimensions(payload);
		}
		offset += size;
	}
	return null;
}

// ---------------------------------------------------------------------------
// WebM / Matroska（EBML）
// ---------------------------------------------------------------------------

/** Tracks 总在第一个 Cluster 之前，通常只有几 KB；窗口取 1MB 兜底 */
const WEBM_PROBE_BYTES = 1024 * 1024;
const MAX_EBML_ELEMENTS = 4096;

const EBML_HEADER_ID = 0x1a45dfa3;
const EBML_DOC_TYPE_ID = 0x4282;
const MKV_SEGMENT_ID = 0x18538067;
const MKV_CLUSTER_ID = 0x1f43b675;
const MKV_TRACKS_ID = 0x1654ae6b;
const MKV_TRACK_ENTRY_ID = 0xae;
const MKV_TRACK_TYPE_ID = 0x83;
const MKV_VIDEO_ID = 0xe0;
const MKV_PIXEL_WIDTH_ID = 0xb0;
const MKV_PIXEL_HEIGHT_ID = 0xba;
const MKV_TRACK_TYPE_VIDEO = 1;

interface EbmlElement {
	id: number;
	dataStart: number;
	/** 已钳制到 limit；大小未知时等于 limit */
	dataEnd: number;
	/** 声明的数据范围超出了可见窗口 */
	truncated: boolean;
}

function readEbmlElement(
	data: Uint8Array,
	pos: number,
	limit: number,
): EbmlElement | null {
	if (pos >= limit) return null;
	const idFirst = data[pos] ?? 0;
	let idLength = 1;
	while (idLength <= 4 && (idFirst & (0x80 >> (idLength - 1))) === 0) {
		idLength += 1;
	}
	if (idLength > 4 || pos + idLength >= limit) return null;
	let id = 0;
	for (let i = 0; i < idLength; i += 1) {
		id = id * 256 + (data[pos + i] ?? 0);
	}

	const sizePos = pos + idLength;
	const sizeFirst = data[sizePos] ?? 0;
	let sizeLength = 1;
	while (sizeLength <= 8 && (sizeFirst & (0x80 >> (sizeLength - 1))) === 0) {
		sizeLength += 1;
	}
	if (sizeLength > 8 || sizePos + sizeLength > limit) return null;
	let size = sizeFirst & (0xff >> sizeLength);
	let allOnes = size === 0xff >> sizeLength;
	for (let i = 1; i < sizeLength; i += 1) {
		const byte = data[sizePos + i] ?? 0;
		size = size * 256 + byte;
		if (byte !== 0xff) allOnes = false;
	}

	const dataStart = sizePos + sizeLength;
	if (allOnes) {
		return { id, dataStart, dataEnd: limit, truncated: false };
	}
	const declaredEnd = dataStart + size;
	return {
		id,
		dataStart,
		dataEnd: Math.min(declaredEnd, limit),
		truncated: declaredEnd > limit,
	};
}

function* iterateEbml(
	data: Uint8Array,
	start: number,
	end: number,
): Generator<EbmlElement> {
	let pos = start;
	for (let i = 0; i < MAX_EBML_ELEMENTS; i += 1) {
		const element = readEbmlElement(data, pos, end);
		if (!element) return;
		yield element;
		if (element.truncated || element.dataEnd <= pos) return;
		pos = element.dataEnd;
	}
}

function readEbmlUint(data: Uint8Array, element: EbmlElement): number {
	let value = 0;
	for (let i = element.dataStart; i < element.dataEnd; i += 1) {
		value = value * 256 + (data[i] ?? 0);
	}
	return value;
}

function readVideoElement(
	data: Uint8Array,
	video: EbmlElement,
): VideoDimensions | null {
	let width = 0;
	let height = 0;
	for (const child of iterateEbml(data, video.dataStart, video.dataEnd)) {
		if (child.id === MKV_PIXEL_WIDTH_ID) width = readEbmlUint(data, child);
		else if (child.id === MKV_PIXEL_HEIGHT_ID) height = readEbmlUint(data, child);
	}
	return width > 0 && height > 0 ? { width, height } : null;
}

function readTracksDimensions(
	data: Uint8Array,
	tracks: EbmlElement,
): VideoDimensions | null {
	for (const entry of iterateEbml(data, tracks.dataStart, tracks.dataEnd)) {
		if (entry.id !== MKV_TRACK_ENTRY_ID) continue;
		let trackType = 0;
		let dimensions: VideoDimensions | null = null;
		for (const child of iterateEbml(data, entry.dataStart, entry.dataEnd)) {
			if (child.id === MKV_TRACK_TYPE_ID) {
				trackType = readEbmlUint(data, child);
			} else if (child.id === MKV_VIDEO_ID) {
				dimensions = readVideoElement(data, child);
			}
		}
		if (trackType === MKV_TRACK_TYPE_VIDEO && dimensions) return dimensions;
	}
	return null;
}

export async function probeWebmDimensions(
	reader: ByteRangeReader,
): Promise<VideoDimensions | null> {
	if (reader.size < 8) return null;
	const window = await reader.read(0, Math.min(reader.size, WEBM_PROBE_BYTES) - 1);
	for (const top of iterateEbml(window, 0, window.length)) {
		if (top.id !== MKV_SEGMENT_ID) continue;
		for (const child of iterateEbml(window, top.dataStart, top.dataEnd)) {
			if (child.id === MKV_TRACKS_ID) {
				return child.truncated ? null : readTracksDimensions(window, child);
			}
			if (child.id === MKV_CLUSTER_ID) return null;
		}
		return null;
	}
	return null;
}

export async function probeVideoDimensions(
	mimeType: string,
	reader: ByteRangeReader,
): Promise<VideoDimensions | null> {
	try {
		if (mimeType === "video/webm") return await probeWebmDimensions(reader);
		if (mimeType === "video/mp4") return await probeMp4Dimensions(reader);
	} catch {
		// 容器头畸形：按“读不出尺寸”处理，不阻断上传
	}
	return null;
}

// ---------------------------------------------------------------------------
// 魔数检测（仅地图视频用）
// ---------------------------------------------------------------------------

/** ftyp 品牌里属于静态图片/RAW 的，不当作视频 */
const NON_VIDEO_FTYP_BRANDS = new Set([
	"avif",
	"avis",
	"heic",
	"heix",
	"heim",
	"heis",
	"hevm",
	"hevs",
	"mif1",
	"msf1",
	"crx ",
]);

function detectWebmHead(head: Uint8Array): boolean {
	const first = readEbmlElement(head, 0, head.length);
	if (!first || first.id !== EBML_HEADER_ID || first.truncated) return false;
	for (const child of iterateEbml(head, first.dataStart, first.dataEnd)) {
		if (child.id === EBML_DOC_TYPE_ID) {
			return asciiAt(head, child.dataStart, child.dataEnd) === "webm";
		}
	}
	return false;
}

function detectMp4Head(head: Uint8Array): boolean {
	if (head.length < 16 || asciiAt(head, 4, 8) !== "ftyp") return false;
	const size = viewOf(head).getUint32(0, false);
	if (size < 16 || size > 4096) return false;
	const brands: string[] = [asciiAt(head, 8, 12)];
	for (let i = 16; i + 4 <= Math.min(size, head.length); i += 4) {
		brands.push(asciiAt(head, i, i + 4));
	}
	return (
		brands.every((brand) => /^[\x20-\x7e]{4}$/.test(brand)) &&
		!brands.some((brand) => NON_VIDEO_FTYP_BRANDS.has(brand))
	);
}

/**
 * 按头部字节判断 WebM / MP4 视频；调用方应先用 `detectFileMimeType` 排除
 * 音频容器（纯 M4A 等），这里只回答“像不像可播放的视频文件”。
 */
export function detectVideoMimeType(
	head: Uint8Array,
): "video/webm" | "video/mp4" | null {
	if (detectWebmHead(head)) return "video/webm";
	if (detectMp4Head(head)) return "video/mp4";
	return null;
}
