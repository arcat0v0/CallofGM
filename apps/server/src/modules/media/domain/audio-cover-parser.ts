/** Maximum raw embedded cover image buffer accepted before sharp sanitization (10 MiB). */
export const MAX_EXTRACTED_COVER_BYTES = 10 * 1024 * 1024;

const MAX_OGG_PAGES = 256;
const MAX_OGG_COMMENT_PACKET_BYTES = 16 * 1024 * 1024;
const MAX_VORBIS_COMMENTS = 1024;
const MAX_MP4_BOXES = 4096;
const MAX_ID3_FRAMES = 4096;

interface CoverCandidate {
	pictureType: number;
	data: Uint8Array;
}

function readUint16BE(data: Uint8Array, offset: number): number {
	return ((data[offset] ?? 0) << 8) | (data[offset + 1] ?? 0);
}

function readUint24BE(data: Uint8Array, offset: number): number {
	return (
		((data[offset] ?? 0) << 16) |
		((data[offset + 1] ?? 0) << 8) |
		(data[offset + 2] ?? 0)
	);
}

function readUint32BE(data: Uint8Array, offset: number): number {
	return (
		(((data[offset] ?? 0) << 24) |
			((data[offset + 1] ?? 0) << 16) |
			((data[offset + 2] ?? 0) << 8) |
			(data[offset + 3] ?? 0)) >>>
		0
	);
}

function readUint32LE(data: Uint8Array, offset: number): number {
	return (
		((data[offset] ?? 0) |
			((data[offset + 1] ?? 0) << 8) |
			((data[offset + 2] ?? 0) << 16) |
			((data[offset + 3] ?? 0) << 24)) >>>
		0
	);
}

function readSynchsafe32(data: Uint8Array, offset: number): number {
	return (
		(((data[offset] ?? 0) & 0x7f) << 21) |
		(((data[offset + 1] ?? 0) & 0x7f) << 14) |
		(((data[offset + 2] ?? 0) & 0x7f) << 7) |
		((data[offset + 3] ?? 0) & 0x7f)
	);
}

function isSynchsafe32(data: Uint8Array, offset: number): boolean {
	return (
		((data[offset] ?? 0) & 0x80) === 0 &&
		((data[offset + 1] ?? 0) & 0x80) === 0 &&
		((data[offset + 2] ?? 0) & 0x80) === 0 &&
		((data[offset + 3] ?? 0) & 0x80) === 0
	);
}

function readAscii(data: Uint8Array, start: number, length: number): string {
	let out = "";
	const end = Math.min(data.length, start + length);
	for (let i = start; i < end; i += 1) {
		out += String.fromCharCode(data[i] ?? 0);
	}
	return out;
}

function pickBestCandidate(candidates: CoverCandidate[]): Uint8Array | null {
	const front = candidates.find((c) => c.pictureType === 3);
	if (front) {
		return front.data;
	}
	return candidates[0]?.data ?? null;
}

function deunsync(input: Uint8Array): Uint8Array {
	const out = new Uint8Array(input.length);
	let write = 0;
	for (let i = 0; i < input.length; i += 1) {
		const byte = input[i] ?? 0;
		out[write] = byte;
		write += 1;
		if (byte === 0xff && i + 1 < input.length && input[i + 1] === 0x00) {
			i += 1;
		}
	}
	return out.subarray(0, write);
}

function findNullTerminator(
	data: Uint8Array,
	start: number,
	utf16: boolean,
): number {
	if (!utf16) {
		for (let i = start; i < data.length; i += 1) {
			if (data[i] === 0x00) {
				return i + 1;
			}
		}
		return -1;
	}
	for (let i = start; i + 1 < data.length; i += 2) {
		if (data[i] === 0x00 && data[i + 1] === 0x00) {
			return i + 2;
		}
	}
	return -1;
}

function parseId3v2PicFrame(frame: Uint8Array): CoverCandidate | null {
	// ID3v2.2 PIC: encoding(1) + imageFormat(3) + pictureType(1) + description(null-term) + imageData
	if (frame.length < 6) {
		return null;
	}
	const encoding = frame[0] ?? 0;
	const format = readAscii(frame, 1, 3);
	if (format === "-->") {
		return null;
	}
	const pictureType = frame[4] ?? 0;
	const utf16 = encoding === 1 || encoding === 2;
	const imageStart = findNullTerminator(frame, 5, utf16);
	if (imageStart < 0 || imageStart >= frame.length) {
		return null;
	}
	const imageData = frame.subarray(imageStart);
	if (imageData.length === 0 || imageData.length > MAX_EXTRACTED_COVER_BYTES) {
		return null;
	}
	return { pictureType, data: imageData };
}

function parseId3v2ApicFrame(frame: Uint8Array): CoverCandidate | null {
	// ID3v2.3 / ID3v2.4 APIC: encoding(1) + mime(null-term) + pictureType(1) + description(null-term) + imageData
	if (frame.length < 4) {
		return null;
	}
	const encoding = frame[0] ?? 0;
	const mimeEnd = findNullTerminator(frame, 1, false);
	if (mimeEnd < 0 || mimeEnd >= frame.length) {
		return null;
	}
	const mime = readAscii(frame, 1, mimeEnd - 2).trim();
	if (mime === "-->") {
		return null;
	}
	const pictureType = frame[mimeEnd] ?? 0;
	const utf16 = encoding === 1 || encoding === 2;
	const imageStart = findNullTerminator(frame, mimeEnd + 1, utf16);
	if (imageStart < 0 || imageStart >= frame.length) {
		return null;
	}
	const imageData = frame.subarray(imageStart);
	if (imageData.length === 0 || imageData.length > MAX_EXTRACTED_COVER_BYTES) {
		return null;
	}
	return { pictureType, data: imageData };
}

function extractFromId3v2(data: Uint8Array): Uint8Array | null {
	if (data.length < 10) {
		return null;
	}
	if (data[0] !== 0x49 || data[1] !== 0x44 || data[2] !== 0x33) {
		return null;
	}
	const majorVersion = data[3] ?? 0;
	if (majorVersion !== 2 && majorVersion !== 3 && majorVersion !== 4) {
		return null;
	}
	if (!isSynchsafe32(data, 6)) {
		return null;
	}
	const flags = data[5] ?? 0;
	const tagUnsync = (flags & 0x80) !== 0;
	const hasExtendedHeader = (flags & 0x40) !== 0;
	const tagSize = readSynchsafe32(data, 6);
	const tagEnd = Math.min(data.length, 10 + tagSize);

	let body = data.subarray(10, tagEnd);
	if (tagUnsync && majorVersion < 4) {
		body = deunsync(body);
	}

	let pos = 0;
	if (hasExtendedHeader && majorVersion >= 3) {
		if (pos + 4 > body.length) {
			return null;
		}
		if (majorVersion === 3) {
			const extSize = readUint32BE(body, pos);
			pos += 4 + extSize;
		} else {
			if (!isSynchsafe32(body, pos)) {
				return null;
			}
			const extSize = readSynchsafe32(body, pos);
			if (extSize < 6) {
				return null;
			}
			pos += extSize;
		}
	}

	const candidates: CoverCandidate[] = [];
	let framesParsed = 0;

	while (pos < body.length && framesParsed < MAX_ID3_FRAMES) {
		if (body[pos] === 0x00) {
			break;
		}
		framesParsed += 1;

		if (majorVersion === 2) {
			if (pos + 6 > body.length) {
				break;
			}
			const frameId = readAscii(body, pos, 3);
			const frameSize = readUint24BE(body, pos + 3);
			pos += 6;
			if (frameSize <= 0 || pos + frameSize > body.length) {
				break;
			}
			if (frameId === "PIC") {
				const parsed = parseId3v2PicFrame(body.subarray(pos, pos + frameSize));
				if (parsed) {
					candidates.push(parsed);
				}
			}
			pos += frameSize;
		} else {
			if (pos + 10 > body.length) {
				break;
			}
			const frameId = readAscii(body, pos, 4);
			const frameSize =
				majorVersion === 4
					? isSynchsafe32(body, pos + 4)
						? readSynchsafe32(body, pos + 4)
						: readUint32BE(body, pos + 4)
					: readUint32BE(body, pos + 4);
			const frameFlags = readUint16BE(body, pos + 8);
			pos += 10;
			if (frameSize <= 0 || pos + frameSize > body.length) {
				break;
			}
			if (frameId === "APIC") {
				let payload = body.subarray(pos, pos + frameSize);
				if (majorVersion === 4) {
					const hasDataLength = (frameFlags & 0x0001) !== 0;
					const frameUnsync = (frameFlags & 0x0002) !== 0;
					if (hasDataLength) {
						if (payload.length < 4) {
							pos += frameSize;
							continue;
						}
						payload = payload.subarray(4);
					}
					if (frameUnsync || tagUnsync) {
						payload = deunsync(payload);
					}
				}
				const parsed = parseId3v2ApicFrame(payload);
				if (parsed) {
					candidates.push(parsed);
				}
			}
			pos += frameSize;
		}
	}

	return pickBestCandidate(candidates);
}

/**
 * Parses a FLAC METADATA_BLOCK_PICTURE binary payload (also used by Ogg Vorbis/Opus).
 */
export function parseFlacPictureBlock(
	block: Uint8Array,
): CoverCandidate | null {
	let pos = 0;
	if (block.length < 32) {
		return null;
	}
	const pictureType = readUint32BE(block, pos);
	pos += 4;

	const mimeLen = readUint32BE(block, pos);
	pos += 4;
	if (mimeLen > block.length - pos) {
		return null;
	}
	const mime = readAscii(block, pos, mimeLen).trim();
	if (mime === "-->") {
		return null;
	}
	pos += mimeLen;

	if (pos + 4 > block.length) {
		return null;
	}
	const descLen = readUint32BE(block, pos);
	pos += 4;
	if (descLen > block.length - pos) {
		return null;
	}
	pos += descLen;

	// width(4) + height(4) + depth(4) + colors(4) + dataLen(4) = 20 bytes
	if (pos + 20 > block.length) {
		return null;
	}
	pos += 16;
	const dataLen = readUint32BE(block, pos);
	pos += 4;

	if (
		dataLen === 0 ||
		dataLen > MAX_EXTRACTED_COVER_BYTES ||
		dataLen > block.length - pos
	) {
		return null;
	}
	return {
		pictureType,
		data: block.subarray(pos, pos + dataLen),
	};
}

function extractFromFlac(data: Uint8Array): Uint8Array | null {
	if (data.length < 8) {
		return null;
	}
	if (
		data[0] !== 0x66 ||
		data[1] !== 0x4c ||
		data[2] !== 0x61 ||
		data[3] !== 0x43
	) {
		return null;
	}

	const candidates: CoverCandidate[] = [];
	let pos = 4;
	let blocks = 0;

	while (pos + 4 <= data.length && blocks < 1024) {
		blocks += 1;
		const header = data[pos] ?? 0;
		const isLast = (header & 0x80) !== 0;
		const blockType = header & 0x7f;
		const blockLen = readUint24BE(data, pos + 1);
		pos += 4;
		if (pos + blockLen > data.length) {
			break;
		}
		if (blockType === 6) {
			const parsed = parseFlacPictureBlock(data.subarray(pos, pos + blockLen));
			if (parsed) {
				candidates.push(parsed);
			}
		}
		pos += blockLen;
		if (isLast) {
			break;
		}
	}

	return pickBestCandidate(candidates);
}

interface Mp4Box {
	type: string;
	dataStart: number;
	end: number;
}

function findMp4Boxes(
	data: Uint8Array,
	start: number,
	end: number,
	targetType: string,
	budget: { remaining: number },
): Mp4Box[] {
	const results: Mp4Box[] = [];
	let pos = start;
	while (pos + 8 <= end && budget.remaining > 0) {
		budget.remaining -= 1;
		const rawSize = readUint32BE(data, pos);
		const type = readAscii(data, pos + 4, 4);
		let headerSize = 8;
		let boxSize = rawSize;

		if (rawSize === 1) {
			if (pos + 16 > end) {
				break;
			}
			const hi = readUint32BE(data, pos + 8);
			const lo = readUint32BE(data, pos + 12);
			if (hi > 0x1fffff) {
				break;
			}
			boxSize = hi * 0x100000000 + lo;
			headerSize = 16;
		} else if (rawSize === 0) {
			boxSize = end - pos;
		}

		if (boxSize < headerSize || pos + boxSize > end) {
			break;
		}

		const boxEnd = pos + boxSize;
		if (type === targetType) {
			results.push({ type, dataStart: pos + headerSize, end: boxEnd });
		}
		pos = boxEnd;
	}
	return results;
}

function extractFromMp4(data: Uint8Array): Uint8Array | null {
	if (data.length < 12) {
		return null;
	}
	if (readAscii(data, 4, 4) !== "ftyp") {
		return null;
	}

	const budget = { remaining: MAX_MP4_BOXES };
	const moovBoxes = findMp4Boxes(data, 0, data.length, "moov", budget);
	for (const moov of moovBoxes) {
		const udtaBoxes = findMp4Boxes(data, moov.dataStart, moov.end, "udta", budget);
		for (const udta of udtaBoxes) {
			const metaBoxes = findMp4Boxes(
				data,
				udta.dataStart,
				udta.end,
				"meta",
				budget,
			);
			for (const meta of metaBoxes) {
				// `meta` is a FullBox: 4-byte version+flags precede child atoms
				if (meta.dataStart + 4 > meta.end) {
					continue;
				}
				const ilstBoxes = findMp4Boxes(
					data,
					meta.dataStart + 4,
					meta.end,
					"ilst",
					budget,
				);
				for (const ilst of ilstBoxes) {
					const covrBoxes = findMp4Boxes(
						data,
						ilst.dataStart,
						ilst.end,
						"covr",
						budget,
					);
					for (const covr of covrBoxes) {
						const dataBoxes = findMp4Boxes(
							data,
							covr.dataStart,
							covr.end,
							"data",
							budget,
						);
						for (const dataBox of dataBoxes) {
							// `data` atom payload starts with 4-byte type indicator + 4-byte locale
							if (dataBox.dataStart + 8 >= dataBox.end) {
								continue;
							}
							const dataType = readUint32BE(data, dataBox.dataStart);
							// 13 = JPEG, 14 = PNG, 27 = BMP, 0 = implicit
							if (
								dataType !== 13 &&
								dataType !== 14 &&
								dataType !== 27 &&
								dataType !== 0
							) {
								continue;
							}
							const imageData = data.subarray(dataBox.dataStart + 8, dataBox.end);
							if (
								imageData.length > 0 &&
								imageData.length <= MAX_EXTRACTED_COVER_BYTES
							) {
								return imageData;
							}
						}
					}
				}
			}
		}
	}
	return null;
}

function decodeBase64(b64: string): Uint8Array | null {
	const cleaned = b64.replace(/\s+/g, "");
	if (cleaned.length === 0) {
		return null;
	}
	const maxBase64Len = Math.ceil((MAX_EXTRACTED_COVER_BYTES * 4) / 3) + 64;
	if (cleaned.length > maxBase64Len) {
		return null;
	}
	try {
		const buf = Buffer.from(cleaned, "base64");
		if (buf.length === 0 || buf.length > MAX_EXTRACTED_COVER_BYTES + 1024) {
			return null;
		}
		return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
	} catch {
		return null;
	}
}

function parseVorbisCommentBlock(
	packet: Uint8Array,
	offset: number,
): Uint8Array | null {
	let pos = offset;
	if (pos + 4 > packet.length) {
		return null;
	}
	const vendorLen = readUint32LE(packet, pos);
	pos += 4;
	if (vendorLen > packet.length - pos) {
		return null;
	}
	pos += vendorLen;

	if (pos + 4 > packet.length) {
		return null;
	}
	const commentCount = Math.min(
		readUint32LE(packet, pos),
		MAX_VORBIS_COMMENTS,
	);
	pos += 4;

	const decoder = new TextDecoder("utf-8", { fatal: false });
	const candidates: CoverCandidate[] = [];
	const prefix = "metadata_block_picture=";

	for (let i = 0; i < commentCount; i += 1) {
		if (pos + 4 > packet.length) {
			break;
		}
		const commentLen = readUint32LE(packet, pos);
		pos += 4;
		if (commentLen > packet.length - pos) {
			break;
		}
		const commentBytes = packet.subarray(pos, pos + commentLen);
		pos += commentLen;

		if (commentBytes.length <= prefix.length) {
			continue;
		}
		const key = readAscii(commentBytes, 0, prefix.length).toLowerCase();
		if (key !== prefix) {
			continue;
		}
		const b64 = decoder.decode(commentBytes.subarray(prefix.length));
		const decoded = decodeBase64(b64);
		if (!decoded) {
			continue;
		}
		const parsed = parseFlacPictureBlock(decoded);
		if (parsed) {
			candidates.push(parsed);
		}
	}

	return pickBestCandidate(candidates);
}

function extractFromOgg(data: Uint8Array): Uint8Array | null {
	if (data.length < 27) {
		return null;
	}
	if (
		data[0] !== 0x4f ||
		data[1] !== 0x67 ||
		data[2] !== 0x67 ||
		data[3] !== 0x53
	) {
		return null;
	}

	let pos = 0;
	let pages = 0;
	let packetChunks: Uint8Array[] = [];
	let packetLength = 0;
	let packetIndex = 0;

	const finalizePacket = (): Uint8Array | null | "continue" => {
		if (packetChunks.length === 0) {
			return "continue";
		}
		let packet: Uint8Array;
		if (packetChunks.length === 1) {
			packet = packetChunks[0]!;
		} else {
			packet = new Uint8Array(packetLength);
			let write = 0;
			for (const chunk of packetChunks) {
				packet.set(chunk, write);
				write += chunk.length;
			}
		}
		packetChunks = [];
		packetLength = 0;
		packetIndex += 1;

		// Vorbis comment header: 0x03 + "vorbis"
		if (
			packet.length > 7 &&
			packet[0] === 0x03 &&
			readAscii(packet, 1, 6) === "vorbis"
		) {
			return parseVorbisCommentBlock(packet, 7);
		}
		// Opus comment header: "OpusTags"
		if (packet.length > 8 && readAscii(packet, 0, 8) === "OpusTags") {
			return parseVorbisCommentBlock(packet, 8);
		}
		// Comments are always in the 2nd packet; stop after packet 3
		if (packetIndex >= 3) {
			return null;
		}
		return "continue";
	};

	while (pos + 27 <= data.length && pages < MAX_OGG_PAGES) {
		if (
			data[pos] !== 0x4f ||
			data[pos + 1] !== 0x67 ||
			data[pos + 2] !== 0x67 ||
			data[pos + 3] !== 0x53
		) {
			break;
		}
		pages += 1;
		const segmentCount = data[pos + 26] ?? 0;
		const segTableStart = pos + 27;
		const bodyStart = segTableStart + segmentCount;
		if (bodyStart > data.length) {
			break;
		}

		let segOffset = bodyStart;
		for (let i = 0; i < segmentCount; i += 1) {
			const segLen = data[segTableStart + i] ?? 0;
			if (segOffset + segLen > data.length) {
				return null;
			}
			if (segLen > 0) {
				if (packetLength + segLen > MAX_OGG_COMMENT_PACKET_BYTES) {
					return null;
				}
				packetChunks.push(data.subarray(segOffset, segOffset + segLen));
				packetLength += segLen;
				segOffset += segLen;
			}
			if (segLen < 255) {
				const result = finalizePacket();
				if (result !== "continue") {
					return result;
				}
			}
		}
		pos = segOffset;
	}

	return null;
}

/**
 * Extracts raw embedded cover image bytes from MP3 (ID3v2.2/2.3/2.4),
 * FLAC, M4A/MP4, or Ogg Vorbis/Opus audio buffers.
 * Returns null if no embedded cover is present or the container cannot be parsed.
 */
export function extractEmbeddedCover(data: Uint8Array): Uint8Array | null {
	if (data.length < 8) {
		return null;
	}
	// ID3v2 header (MP3, or ID3-wrapped FLAC/AAC)
	if (data[0] === 0x49 && data[1] === 0x44 && data[2] === 0x33) {
		const id3Cover = extractFromId3v2(data);
		if (id3Cover) {
			return id3Cover;
		}
		// Some FLAC files have an ID3v2 tag prepended; check after ID3 tag
		if (data.length >= 10 && isSynchsafe32(data, 6)) {
			const id3End = 10 + readSynchsafe32(data, 6);
			if (id3End + 8 <= data.length) {
				return extractFromFlac(data.subarray(id3End));
			}
		}
		return null;
	}
	// FLAC
	if (
		data[0] === 0x66 &&
		data[1] === 0x4c &&
		data[2] === 0x61 &&
		data[3] === 0x43
	) {
		return extractFromFlac(data);
	}
	// Ogg Vorbis / Opus
	if (
		data[0] === 0x4f &&
		data[1] === 0x67 &&
		data[2] === 0x67 &&
		data[3] === 0x53
	) {
		return extractFromOgg(data);
	}
	// M4A / MP4
	if (data.length >= 12 && readAscii(data, 4, 4) === "ftyp") {
		return extractFromMp4(data);
	}
	return null;
}
