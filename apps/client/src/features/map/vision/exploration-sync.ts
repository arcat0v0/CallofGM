import {
	FOG_EXPLORATION_UPLOAD_INTERVAL_MS,
	FogExplorationSnapshot,
	fogExplorationResolution,
	FogExplorationUpload,
	type MapConfig,
} from "@cogm/shared";
import { api, isApiError } from "@/lib/api";
import { ExplorationBitmap } from "./exploration-bitmap";

export interface ExplorationIdentity {
	sessionId: string;
	sceneId: string;
	userId: string;
	levelId?: string;
}

export interface ExplorationBinding {
	identity(sceneId: string): ExplorationIdentity | null;
	subscribeReset(callback: (sceneId: string) => void): () => void;
}

export interface ExplorationTransport {
	read(identity: ExplorationIdentity, signal: AbortSignal): Promise<FogExplorationSnapshot>;
	write(identity: ExplorationIdentity, bitmap: FogExplorationUpload, leaving: boolean): Promise<void>;
}

function path({ sessionId, sceneId, levelId }: ExplorationIdentity): string {
	const endpoint = `/sessions/${encodeURIComponent(sessionId)}/scenes/${encodeURIComponent(sceneId)}/fog-exploration`;
	return levelId ? `${endpoint}?levelId=${encodeURIComponent(levelId)}` : endpoint;
}

const transport: ExplorationTransport = {
	async read(identity, signal) {
		return FogExplorationSnapshot.parse(await api(path(identity), { signal }));
	},
	write(identity, bitmap, leaving) {
		const body = JSON.stringify(bitmap);
		// Fetch keepalive shares a 64 KiB per-context budget. Large maps use ordinary fetch.
		return api(path(identity), { method: "PUT", body, keepalive: leaving && body.length < 60 * 1024 });
	},
};

/** Owned by one scene/account/resolution. Revision changes discard pre-reset local bits. */
export class ExplorationSync {
	bitmap: ExplorationBitmap;
	private revision: FogExplorationSnapshot["revision"] | undefined;
	private dirty = false;
	private activeUpload = false;
	private lastAttempt = -Infinity;
	private timer: ReturnType<typeof setTimeout> | undefined;
	private request: AbortController | undefined;
	private closed = false;
	private generation = 0;
	private readonly pendingKey: string | null;
	private readonly attemptKey: string | null;

	constructor(
		config: MapConfig,
		private readonly identity: ExplorationIdentity | null,
		private readonly onChange: (reason: "load" | "reset") => void,
		private readonly remote = transport,
		private readonly now = Date.now,
		private readonly sample?: (bitmap: ExplorationBitmap) => void,
	) {
		const { width, height } = fogExplorationResolution(config);
		this.bitmap = new ExplorationBitmap(width, height);
		this.pendingKey = identity ? `cogm.map.exploration:${JSON.stringify(identity)}` : null;
		this.attemptKey = this.pendingKey ? `${this.pendingKey}:attempt` : null;
		try {
			const stored = this.attemptKey ? sessionStorage.getItem(this.attemptKey) : null;
			if (stored !== null) {
				const time = Number(stored);
				if (Number.isFinite(time) && time <= this.now()) this.lastAttempt = time;
			}
		} catch { /* The server still enforces the upload interval. */ }
		void this.load();
	}

	private async load(): Promise<void> {
		if (!this.identity || this.closed) return;
		const controller = new AbortController();
		this.request = controller;
		try {
			const result = await this.remote.read(this.identity, controller.signal);
			if (controller.signal.aborted || this.closed) return;
			if (result.width !== this.bitmap.width || result.height !== this.bitmap.height) return;
			this.revision = result.revision;
			if (result.bitmap) {
				const local = this.bitmap;
				this.bitmap = new ExplorationBitmap(result.width, result.height, result.bitmap.runs);
				this.bitmap.merge(local);
			}
			this.restorePending();
			this.onChange("load");
			this.schedule();
		} catch {
			if (!controller.signal.aborted && !this.closed) {
				this.timer = setTimeout(() => { this.timer = undefined; void this.load(); }, FOG_EXPLORATION_UPLOAD_INTERVAL_MS);
			}
		}
	}

	markDirty(): void {
		this.dirty = true;
		this.schedule();
	}

	private payload(): FogExplorationUpload | null {
		if (!this.revision) return null;
		this.sample?.(this.bitmap);
		return {
			width: this.bitmap.width,
			height: this.bitmap.height,
			revision: this.revision,
			format: "rle-v1",
			runs: this.bitmap.encode(),
		};
	}

	private restorePending(): void {
		if (!this.pendingKey || !this.revision) return;
		try {
			const raw = sessionStorage.getItem(this.pendingKey);
			if (!raw) return;
			const { success, data } = FogExplorationUpload.safeParse(JSON.parse(raw));
			if (!success || data.width !== this.bitmap.width || data.height !== this.bitmap.height ||
				data.revision.scene !== this.revision.scene || data.revision.user !== this.revision.user) {
				this.clearPending();
				return;
			}
			this.bitmap.merge(new ExplorationBitmap(data.width, data.height, data.runs));
			this.dirty = true;
		} catch { this.clearPending(); }
	}

	private clearPending(): void {
		try { if (this.pendingKey) sessionStorage.removeItem(this.pendingKey); } catch { /* Storage may be unavailable. */ }
	}

	/** Keep throttled progress across reloads and renderer remounts in this tab. */
	checkpoint(): void {
		if (this.pendingKey && (this.dirty || this.activeUpload)) {
			try {
				const payload = this.payload();
				if (payload) sessionStorage.setItem(this.pendingKey, JSON.stringify(payload));
			} catch { /* Quota and privacy settings leave the normal PUT path available. */ }
		}
		void this.flush(true);
	}

	private schedule(): void {
		if (this.closed || !this.dirty || !this.revision || !this.identity || this.activeUpload || this.timer !== undefined) return;
		const delay = Math.max(0, this.lastAttempt + FOG_EXPLORATION_UPLOAD_INTERVAL_MS - this.now());
		this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, delay);
	}

	async flush(leaving = false): Promise<void> {
		if (this.closed || !this.dirty || !this.identity || !this.revision || this.activeUpload) return;
		if (this.now() - this.lastAttempt < FOG_EXPLORATION_UPLOAD_INTERVAL_MS) {
			this.schedule();
			return;
		}
		const payload = this.payload();
		if (!payload) return;
		clearTimeout(this.timer);
		this.timer = undefined;
		const generation = this.generation;
		this.lastAttempt = this.now();
		try {
			if (this.attemptKey) sessionStorage.setItem(this.attemptKey, String(this.lastAttempt));
		} catch { /* The current controller still tracks the upload interval. */ }
		this.activeUpload = true;
		this.dirty = false;
		try {
			await this.remote.write(this.identity, payload, leaving);
			if (!this.closed && generation === this.generation && !this.dirty) this.clearPending();
		} catch (error) {
			if (generation === this.generation && !this.closed) {
				if (isApiError(error) && error.code === "FOG_EXPLORATION_STALE") this.reset();
				else this.dirty = true;
			}
		} finally {
			this.activeUpload = false;
			this.schedule();
		}
	}

	reset(): void {
		this.generation++;
		this.clearPending();
		this.request?.abort();
		clearTimeout(this.timer);
		this.timer = undefined;
		this.dirty = false;
		this.revision = undefined;
		this.bitmap = new ExplorationBitmap(this.bitmap.width, this.bitmap.height);
		this.onChange("reset");
		void this.load();
	}

	dispose(): void {
		this.checkpoint();
		this.closed = true;
		this.request?.abort();
		clearTimeout(this.timer);
	}
}
