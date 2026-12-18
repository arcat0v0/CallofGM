import { AmbientSoundData, LightData, type SceneDoc, type TrackDto } from "@cogm/shared";
import { Headphones } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FilterChip } from "@/components/ui/chip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fetchAllPages } from "@/lib/api";
import { effectiveVolume } from "@/lib/local-volume";
import { t, useI18nVersion } from "@/i18n";
import { usePlayStore } from "@/stores/play-store";
import { ambientAudition } from "../ambient/ambient-audition";
import type { MapSession } from "../map-session";
import { ButtonRow, PanelShell, ToggleRow } from "../scene-tools/panel-parts";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { WALL_PRESETS, wallPresetKeys, wallTypePatches, type EditMode, type WallPreset } from "./edit-model";
import { mapEditing, type EditState } from "./edit-state";
import { EDIT_LABELS, editError } from "./edit-tool";
import { DarknessFields, LightFields, NumberField } from "./source-fields";

export function EditPanel({ session, mode }: { session: MapSession; mode: EditMode }) {
	useI18nVersion();
	const editor = mapEditing(session.engine);
	const state = useSyncExternalStore(editor.subscribe, editor.get);
	useCollectionVersion(session);
	const { store } = session;
	if (!store.permissions.isGm) return null;
	const title = EDIT_LABELS[mode];
	const selected = store.getDocs("walls").filter(({ id }) => state.selected.has(id));
	const light = state.sourceId ? store.getDoc("lights", state.sourceId) : undefined;
	const sound = state.sourceId ? store.getDoc("ambientSounds", state.sourceId) : undefined;
	return <PanelShell title={title} label={title}>
		{mode === "wall" ? <>
			<div className="flex flex-wrap gap-1">
				{([["draw", "绘制"], ["select", "选择"], ["split", "分割"]] as const).map(([wallAction, label]) =>
					<Button key={wallAction} type="button" size="sm" variant={wallAction === state.wallAction ? "primary" : "outline"}
						onClick={() => editor.set({ wallAction, start: null, pointer: null })}>{label}</Button>)}
			</div>
			{state.wallAction === "draw" ? (
				<p className="text-md-on-surface-variant text-label-small">{t("map.wall.chainHint")}</p>
			) : null}
			<Select value={state.preset} onValueChange={(preset) => editor.set({ preset: preset as WallPreset })}>
				<SelectTrigger aria-label="墙体类型"><SelectValue /></SelectTrigger>
				<SelectContent>{wallPresetKeys.map((key, i) => <SelectItem key={key} value={key}>{i + 1} · {WALL_PRESETS[key][0]}</SelectItem>)}</SelectContent>
			</Select>
			<ToggleRow label="吸附格心" checked={state.snap === "center"} onCheckedChange={(checked) => editor.set({ snap: checked ? "center" : "vertex" })} />
			{state.start ? <Button type="button" size="sm" variant="outline" onClick={() => editor.set({ start: null, pointer: null })}>结束墙链</Button> : null}
			{state.wallAction === "select" && selected.length > 0 ? <div className="flex flex-wrap gap-1">
				<Button type="button" size="sm" onClick={() => void store.update("walls", wallTypePatches(selected, state.preset)).catch(editError)}>应用类型</Button>
				<Button type="button" size="sm" variant="outline" onClick={() => {
					void store.remove("walls", selected.map(({ id }) => id)).then(() => editor.set({ selected: new Set() })).catch(editError);
				}}>删除 ({selected.length})</Button>
			</div> : null}
		</> : mode === "light" ? light ? <LightForm key={light.id} light={light} session={session} /> : <p>点击地图放置或选择光源</p>
			: <SoundPanel session={session} state={state} sound={sound} />}
	</PanelShell>;
}

function LightForm({ light, session }: { light: SceneDoc<"lights">; session: MapSession }) {
	const [value, set] = useState(light);
	useEffect(() => set(light), [light]);
	return <form className="flex flex-col gap-2" onSubmit={(event) => {
		event.preventDefault();
		const parsed = LightData.safeParse(value);
		if (!parsed.success) { toast.error("请检查光源属性及黑暗范围"); return; }
		void session.store.update("lights", [{ ...parsed.data, id: light.id, hidden: value.hidden }]).catch(editError);
	}}>
		<LightFields value={value} set={(next) => set({ ...value, ...next })} />
		<NumberField label="旋转角度" min={-3600} max={3600} value={value.rotation} set={(rotation) => set({ ...value, rotation })} />
		<ToggleRow label="对玩家隐藏" checked={value.hidden} onCheckedChange={(hidden) => set({ ...value, hidden })} />
		<SourceActions remove={() => session.store.remove("lights", [light.id])} />
	</form>;
}

function AmbientAuditionControl({ session }: { session: MapSession }) {
	const audition = ambientAudition(session.engine);
	const state = useSyncExternalStore(audition.subscribe, audition.get, audition.get);
	const muted = usePlayStore((s) => s.muted);
	const localVolume = usePlayStore((s) => s.localVolume);
	const ambientVolume = usePlayStore((s) => s.ambientVolume);
	const bgmVolume = usePlayStore((s) => s.bgm?.volume ?? 100);
	const broadcastVolume = session.store.kind === "session" ? bgmVolume : 100;
	const mix =
		(effectiveVolume({
			broadcastVolume,
			localVolume,
			muted,
			isGm: session.store.permissions.isGm,
		}) *
			ambientVolume) /
		100;
	const statusKey = !state.enabled
		? "map.listen.hint"
		: mix <= 0
			? "map.listen.muted"
			: state.blocked
				? "map.listen.blocked"
				: state.pointer
					? "map.listen.active"
					: "map.listen.ready";
	return (
		<div className="bg-md-surface-container-high/60 border-md-outline-variant/50 flex flex-col gap-1.5 rounded-lg border p-2">
			<FilterChip
				pressed={state.enabled}
				onPressedChange={(next) => audition.setEnabled(next)}
				aria-description={t("map.listen.hint")}
				title={t("map.listen.hint")}
				className="h-9 w-fit px-3 text-label-medium max-lg:h-11"
			>
				<Headphones aria-hidden className="size-4 group-data-[state=on]:hidden" />
				{t("map.listen.toggle")}
			</FilterChip>
			<p
				role="status"
				className="text-md-on-surface-variant text-label-small leading-snug"
			>
				{t(statusKey)}
			</p>
		</div>
	);
}

function SoundPanel({ session, state, sound }: { session: MapSession; state: EditState; sound?: SceneDoc<"ambientSounds"> }) {
	const [tracks, setTracks] = useState<TrackDto[]>([]);
	useEffect(() => {
		let current = true;
		void fetchAllPages<TrackDto>("/gm/modules/tracks").then((items) => {
			if (current) setTracks(items.filter(({ audioAssetId }) => audioAssetId));
		}).catch((error) => { if (current) editError(error); });
		return () => { current = false; };
	}, []);
	const library = Array.from(new Map(tracks.map((track) => [track.audioAssetId, track])).values());
	return <>
		<AmbientAuditionControl session={session} />
		{sound ? <SoundForm key={sound.id} sound={sound} session={session} tracks={library} /> : <>
			<AudioPicker tracks={library} assetId={state.soundAssetId ?? ""} set={(soundAssetId) => mapEditing(session.engine).set({ soundAssetId })} />
			<p>{state.soundAssetId ? "点击地图放置环境音" : "选择音频后点击地图放置"}</p>
		</>}
	</>;
}

function AudioPicker({ tracks, assetId, set }: { tracks: TrackDto[]; assetId: string; set(assetId: string): void }) {
	return <Select value={assetId} onValueChange={set}>
		<SelectTrigger aria-label="选择音频素材"><SelectValue placeholder="从音乐库选择音频" /></SelectTrigger>
		<SelectContent>
			{assetId && !tracks.some((track) => track.audioAssetId === assetId) ? <SelectItem value={assetId}>当前音频</SelectItem> : null}
			{tracks.map(({ audioAssetId, name }) => audioAssetId ? <SelectItem key={audioAssetId} value={audioAssetId}>{name}</SelectItem> : null)}
		</SelectContent>
	</Select>;
}

function SoundForm({ sound, session, tracks }: { sound: SceneDoc<"ambientSounds">; session: MapSession; tracks: TrackDto[] }) {
	const [value, set] = useState(sound);
	useEffect(() => set(sound), [sound]);
	return <form className="flex flex-col gap-2" onSubmit={(event) => {
		event.preventDefault();
		const parsed = AmbientSoundData.safeParse(value);
		if (!parsed.success) { toast.error("请检查环境音属性及黑暗范围"); return; }
		void session.store.update("ambientSounds", [{ ...parsed.data, id: sound.id, hidden: value.hidden }]).catch(editError);
	}}>
		<AudioPicker tracks={tracks} assetId={value.assetId} set={(assetId) => set({ ...value, assetId })} />
		<NumberField label="半径" value={value.radius} set={(radius) => set({ ...value, radius })} />
		<NumberField label="音量" value={value.volume} max={1} step={0.01} set={(volume) => set({ ...value, volume })} />
		<DarknessFields value={value.darkness} set={(darkness) => set({ ...value, darkness })} />
		<ToggleRow label="距离衰减" checked={value.easing} onCheckedChange={(easing) => set({ ...value, easing })} />
		<ToggleRow label="墙体阻挡" checked={value.walls} onCheckedChange={(walls) => set({ ...value, walls })} />
		<ToggleRow label="对玩家隐藏" checked={value.hidden} onCheckedChange={(hidden) => set({ ...value, hidden })} />
		<SourceActions remove={() => session.store.remove("ambientSounds", [sound.id])} />
	</form>;
}

function SourceActions({ remove }: { remove(): Promise<void> }) {
	return <ButtonRow>
		<Button type="submit" size="sm">保存</Button>
		<Button type="button" size="sm" variant="outline" onClick={() => void remove().catch(editError)}>删除</Button>
	</ButtonRow>;
}
