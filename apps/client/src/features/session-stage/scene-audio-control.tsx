import type { PlayViewport } from "@cogm/theme-sdk";
import { Volume2, VolumeX } from "lucide-react";
import { getTrackCover } from "@/components/shared/track-cover";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { bgmShowsProgress, bgmStatusLabel } from "@/lib/audio-status";
import { cn } from "@/lib/utils";
import { usePlayStore } from "@/stores/play-store";
import { LocalVolumeControl } from "./local-volume-control";
import { SceneAudioStatus } from "./scene-audio-status";

function SceneAudioControl({ variant }: { variant: PlayViewport }) {
	const bgm = usePlayStore((state) => state.bgm);
	const catalogTracks = usePlayStore((state) => state.catalogTracks);
	const currentTrack = catalogTracks.find((track) => track.id === bgm?.trackId);
	const trackCover = getTrackCover(currentTrack);
	const bgmCover = getTrackCover(bgm);
	const coverAssetId = trackCover.coverAssetId ?? bgmCover.coverAssetId;
	const coverUrl = trackCover.coverUrl ?? bgmCover.coverUrl;
	const muted = usePlayStore((state) => state.muted);
	const setMuted = usePlayStore((state) => state.setMuted);
	const localVolume = usePlayStore((state) => state.localVolume);
	const setLocalVolume = usePlayStore((state) => state.setLocalVolume);
	const inMap = usePlayStore((state) => state.mapScene !== null);
	const ambientVolume = usePlayStore((state) => state.ambientVolume);
	const setAmbientVolume = usePlayStore((state) => state.setAmbientVolume);
	const ambient = inMap ? (
		<LocalVolumeControl value={ambientVolume} onChange={setAmbientVolume} label={t("stage.ambientVolume")}
			compact className="stage-glass rounded-full px-2" />
	) : null;
	const label = muted ? t("stage.unmute") : t("stage.mute");
	const quietVolumeFill = bgm?.playing
		? undefined
		: "[&_[data-slot=slider-range]]:opacity-65";

	if (variant !== "desktop") {
		return (
			<div
				className={cn("flex shrink-0 items-center gap-1.5", quietVolumeFill)}
				title={bgmStatusLabel(bgm)}
			>
				<Button
					type="button"
					variant="tertiary"
					size="icon-sm"
					aria-label={label}
					className="stage-glass shrink-0"
					onClick={() => setMuted(!muted)}
				>
					{muted ? (
						<VolumeX className="size-4" />
					) : (
						<Volume2 className="size-4" />
					)}
				</Button>
				<LocalVolumeControl
					value={localVolume}
					onChange={setLocalVolume}
					compact
					className="stage-glass rounded-full px-2"
				/>
				{ambient}
			</div>
		);
	}

	return (
		<>
		<SceneAudioStatus
			className={quietVolumeFill}
			trackName={bgmStatusLabel(bgm)}
			coverAssetId={coverAssetId}
			coverUrl={coverUrl}
			playing={Boolean(bgm?.playing)}
			volume={muted ? 0 : (bgm?.volume ?? 0)}
			showProgress={bgmShowsProgress(bgm)}
			muted={muted}
			onMuteToggle={() => setMuted(!muted)}
			localVolume={localVolume}
			onLocalVolumeChange={setLocalVolume}
		/>
		{ambient}
		</>
	);
}

export { SceneAudioControl };
