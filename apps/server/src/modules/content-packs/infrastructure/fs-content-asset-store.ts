import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import type { ContentAssetStore } from "../application/ports";

/** 资源文件存放于 `<root>/<packId>/assets/…`；写入先落临时目录再整体替换，避免半成品 */
export class FsContentAssetStore implements ContentAssetStore {
	constructor(private readonly rootDir: string) {}

	private assetsDir(packId: string): string {
		return resolve(this.rootDir, packId, "assets");
	}

	async replacePackAssets(
		packId: string,
		files: ReadonlyMap<string, Uint8Array>,
	): Promise<void> {
		const finalDir = this.assetsDir(packId);
		if (files.size === 0) {
			await rm(finalDir, { recursive: true, force: true });
			return;
		}
		const tempRoot = join(this.rootDir, ".tmp");
		await mkdir(tempRoot, { recursive: true });
		const tempDir = join(tempRoot, crypto.randomUUID());
		try {
			for (const [name, data] of files) {
				// 包内路径为 assets/<相对路径>；落盘时去掉 assets/ 前缀
				const relative = name.replace(/^assets\//, "");
				const target = resolve(tempDir, relative);
				if (!target.startsWith(`${tempDir}${sep}`)) {
					throw new Error(`illegal asset path: ${name}`);
				}
				await mkdir(dirname(target), { recursive: true });
				await writeFile(target, data);
			}
			await mkdir(dirname(finalDir), { recursive: true });
			await rm(finalDir, { recursive: true, force: true });
			await rename(tempDir, finalDir);
		} catch (error) {
			await rm(tempDir, { recursive: true, force: true });
			throw error;
		}
	}

	async removePackAssets(packId: string): Promise<void> {
		await rm(resolve(this.rootDir, packId), { recursive: true, force: true });
	}

	async resolveAsset(
		packId: string,
		relativePath: string,
	): Promise<string | null> {
		if (
			!/^[a-z0-9][a-z0-9-]{0,63}$/.test(packId) ||
			!relativePath ||
			relativePath.includes("\\") ||
			relativePath.split("/").some((part) => part === "" || part === "." || part === "..")
		) {
			return null;
		}
		const base = this.assetsDir(packId);
		const target = resolve(base, relativePath);
		if (!target.startsWith(`${base}${sep}`)) return null;
		try {
			return (await stat(target)).isFile() ? target : null;
		} catch {
			return null;
		}
	}
}
