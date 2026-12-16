import type { BgmState, SePlayedEvent } from "@cogm/shared";
import { t } from "@/i18n";
import { LOCAL_VOLUME_DEFAULT, normalizeLocalVolume } from "@/lib/local-volume";
import {
	readLocalMuted,
	readLocalVolume,
	writeLocalMuted,
	writeLocalVolume,
} from "@/lib/storage";
import {
	isEventPayload,
	type PlaySliceCreator,
	type PlayState,
} from "../types";

const AMBIENT_VOLUME_KEY = "cogm.ambientVolume";

export type AudioSlice = {
	bgm: BgmState | null;
	seCue: SePlayedEvent | null;
	bgmTransitionMs: number;
	audioPlaybackStatus: "idle" | "loading" | "ready" | "error";
	audioPlaybackError: string | null;
	audioRetryRevision: number;
	muted: boolean;
	localVolume: number;
	ambientVolume: number;
	setAmbientVolume: (volume: number) => void;
	setMuted: (muted: boolean) => void;
	setLocalVolume: (localVolume: number) => void;
	clearSeCue: () => void;
	setAudioPlaybackStatus: (status: AudioSlice["audioPlaybackStatus"]) => void;
	retryAudioPlayback: () => void;
};

export const audioDefaults = {
	bgm: null as BgmState | null,
	seCue: null as SePlayedEvent | null,
	bgmTransitionMs: 400,
	audioPlaybackStatus: "idle" as AudioSlice["audioPlaybackStatus"],
	audioPlaybackError: null as string | null,
	audioRetryRevision: 0,
	muted: false,
	localVolume: LOCAL_VOLUME_DEFAULT,
	ambientVolume: LOCAL_VOLUME_DEFAULT,
};

export function readAudioPreferences(): Pick<
	AudioSlice,
	"localVolume" | "muted" | "ambientVolume"
> {
	return { localVolume: readLocalVolume(), muted: readLocalMuted(), ambientVolume: readLocalVolume(AMBIENT_VOLUME_KEY) };
}

export const createAudioSlice: PlaySliceCreator<AudioSlice> = (set) => ({
	...audioDefaults,
	...readAudioPreferences(),
	setMuted: (muted) => {
		writeLocalMuted(muted);
		set({ muted });
	},
	setLocalVolume: (localVolume) => {
		const next = normalizeLocalVolume(localVolume);
		writeLocalVolume(next);
		set({ localVolume: next });
	},
	setAmbientVolume: (value) => {
		const ambientVolume = normalizeLocalVolume(value);
		writeLocalVolume(ambientVolume, AMBIENT_VOLUME_KEY);
		set({ ambientVolume });
	},
	clearSeCue: () => set({ seCue: null }),
	setAudioPlaybackStatus: (audioPlaybackStatus) =>
		set({
			audioPlaybackStatus,
			audioPlaybackError:
				audioPlaybackStatus === "error" ? t("stage.audioPlaybackFailed") : null,
		}),
	retryAudioPlayback: () =>
		set((state) => ({
			audioRetryRevision: state.audioRetryRevision + 1,
			audioPlaybackStatus: "loading",
			audioPlaybackError: null,
		})),
});

export function reduceBgm(
	state: PlayState,
	payload: Record<string, unknown>,
): Partial<PlayState> {
	const bgm = (payload.bgm ?? payload) as BgmState;
	if (!bgm || typeof bgm !== "object") {
		return {};
	}
	const transitionMs =
		typeof payload.transitionMs === "number"
			? payload.transitionMs
			: audioDefaults.bgmTransitionMs;
	const nextCoverUrl = bgm.coverUrl ?? null;
	const nextCoverAssetId = bgm.coverAssetId ?? null;
	if (bgm.trackId && (nextCoverUrl || nextCoverAssetId)) {
		const idx = state.catalogTracks.findIndex(
			(track) => track.id === bgm.trackId,
		);
		const existing = idx >= 0 ? state.catalogTracks[idx] : undefined;
		if (
			existing &&
			((nextCoverUrl && !existing.coverUrl) ||
				(nextCoverAssetId && !existing.coverAssetId))
		) {
			const catalogTracks = [...state.catalogTracks];
			catalogTracks[idx] = {
				...existing,
				coverUrl: existing.coverUrl ?? nextCoverUrl,
				coverAssetId: existing.coverAssetId ?? nextCoverAssetId,
			};
			return { bgm, bgmTransitionMs: transitionMs, catalogTracks };
		}
	}
	return { bgm, bgmTransitionMs: transitionMs };
}

export function reduceSeCue(payload: unknown): Partial<AudioSlice> {
	const cue = (isEventPayload(payload) ? payload : {}) as SePlayedEvent;
	return cue.trackId ? { seCue: cue } : {};
}
