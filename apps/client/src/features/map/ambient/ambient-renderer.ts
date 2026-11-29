import { Howl } from "howler";
import { usePlayStore } from "@/stores/play-store";
import { mediaUrl } from "@/lib/api";
import { effectiveVolume } from "@/lib/local-volume";
import type { MapLayerRendererRegistration, MapRenderContext } from "../engine/layers";
import { ambientListeners, AmbientField } from "./ambient-model";

import { AmbientMixer } from "./ambient-mixer";

export const ambientRenderer: MapLayerRendererRegistration = {
	id: "ambient-sound",
	layer: "controls",
	create() {
		const field = new AmbientField();
		const mixer = new AmbientMixer((assetId) => {
			const howl = new Howl({ src: [mediaUrl(assetId)!], format: ["mp3"], loop: true, volume: 0 });
			howl.on("playerror", () => howl.once("unlock", () => howl.play()));
			return howl;
		});
		let destroyed = false;
		let scheduled = false;
		let unlocked = false;
		return {
			mount({ engine, store, bag }: MapRenderContext) {
				if (store.kind !== "session") return;
				const reconcile = () => {
					const { config } = engine;
					const gm = store.permissions.isGm;
					const listeners = ambientListeners(store.getDocs("tokens"), engine.getSelection(),
						(token) => store.permissions.ownsToken(token), gm, engine.getView().center, config.grid.size);
					const { muted, localVolume, ambientVolume, bgm } = usePlayStore.getState();
					const mix = effectiveVolume({ broadcastVolume: bgm?.volume ?? 100, localVolume, muted, isGm: gm }) * ambientVolume / 100;
					const sources = unlocked && mix > 0
						? field.gains(config, store.getDocs("ambientSounds"), store.getDocs("walls"), listeners, gm)
						: [];
					mixer.update(sources, mix);
				};
				const schedule = () => {
					if (scheduled || destroyed) return;
					scheduled = true;
					engine.nextFrame(() => { scheduled = false; if (!destroyed) reconcile(); });
				};
				const gesture = () => { unlocked = true; reconcile(); };
				const events = ["pointerdown", "keydown"] as const;
				if (navigator.userActivation?.hasBeenActive) unlocked = true;
				for (const event of events) window.addEventListener(event, gesture, { once: true });
				bag.add(() => { for (const event of events) window.removeEventListener(event, gesture); });
				bag.add(store.subscribe((change) => {
					if (change.type === "reset") mixer.clear();
					if (change.type !== "docs" || ["tokens", "ambientSounds", "walls"].includes(change.collection)) schedule();
				}));
				bag.add(engine.events.on("selection", schedule));
				bag.add(engine.events.on("viewport", () => { if (store.permissions.isGm && engine.getSelection().length === 0) schedule(); }));
				bag.add(usePlayStore.subscribe((next, previous) => {
					if (next.bgm?.volume !== previous.bgm?.volume || next.muted !== previous.muted ||
						next.localVolume !== previous.localVolume || next.ambientVolume !== previous.ambientVolume) schedule();
				}));
				schedule();
			},
			destroy() {
				destroyed = true;
				mixer.clear();
			},
		};
	},
};
