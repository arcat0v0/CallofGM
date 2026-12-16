import sharp from "sharp";
import { MAX_EXTRACTED_COVER_BYTES } from "../domain/audio-cover-parser";
import { MAX_IMAGE_INPUT_PIXELS } from "./sharp-image-processor";

export const AUDIO_COVER_MAX_SIDE_PX = 512;
const AUDIO_COVER_WEBP_QUALITY = 82;

export interface AudioCoverSanitizer {
	sanitize(rawImage: Uint8Array): Promise<Uint8Array | null>;
}

/**
 * Validates and transcodes raw embedded cover bytes into a bounded WebP image
 * (max 512x512) using sharp so untrusted audio files cannot smuggle huge or malformed images.
 */
export class SharpAudioCoverSanitizer implements AudioCoverSanitizer {
	async sanitize(rawImage: Uint8Array): Promise<Uint8Array | null> {
		if (
			rawImage.byteLength === 0 ||
			rawImage.byteLength > MAX_EXTRACTED_COVER_BYTES
		) {
			return null;
		}
		try {
			const output = await sharp(rawImage, {
				limitInputPixels: MAX_IMAGE_INPUT_PIXELS,
				failOn: "error",
			})
				.rotate()
				.resize({
					width: AUDIO_COVER_MAX_SIDE_PX,
					height: AUDIO_COVER_MAX_SIDE_PX,
					fit: "inside",
					withoutEnlargement: true,
				})
				.webp({ quality: AUDIO_COVER_WEBP_QUALITY })
				.toBuffer();
			if (output.byteLength === 0) {
				return null;
			}
			return new Uint8Array(
				output.buffer,
				output.byteOffset,
				output.byteLength,
			);
		} catch {
			return null;
		}
	}
}
