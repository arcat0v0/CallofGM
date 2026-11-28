import {
	ContentPackInvalidError,
	ContentPackTooLargeError,
} from "../domain/errors";

export async function downloadPinnedContent(
	url: string,
	maxBytes: number,
): Promise<Uint8Array> {
	let response: Response;
	try {
		response = await fetch(url, {
			redirect: "error",
			signal: AbortSignal.timeout(45_000),
		});
	} catch {
		throw new ContentPackInvalidError("无法下载锁定的内容包源文件");
	}
	if (!response.ok || !response.body)
		throw new ContentPackInvalidError("无法下载锁定的内容包源文件");
	if (Number(response.headers.get("content-length")) > maxBytes) {
		await response.body.cancel();
		throw new ContentPackTooLargeError();
	}
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			total += value.byteLength;
			if (total > maxBytes) {
				await reader.cancel();
				throw new ContentPackTooLargeError();
			}
			chunks.push(value);
		}
	} catch (error) {
		if (error instanceof ContentPackTooLargeError) throw error;
		throw new ContentPackInvalidError("内容包源文件下载中断");
	} finally {
		reader.releaseLock();
	}
	const bytes = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}
