import { create } from "zustand";
import {
	isMapQualityPreference,
	type MapQualityPreference,
} from "@/features/map/engine/quality";
import {
	readMapQualityPreference,
	writeMapQualityPreference,
} from "@/lib/storage";

type MapQualityState = {
	/** `auto` 按设备信号决定档位；其余为玩家手动覆盖，仅保存在本机 */
	preference: MapQualityPreference;
	setPreference: (preference: MapQualityPreference) => void;
};

export function readStoredQualityPreference(): MapQualityPreference {
	const raw = readMapQualityPreference();
	return isMapQualityPreference(raw) ? raw : "auto";
}

export const useMapQualityStore = create<MapQualityState>((set) => ({
	preference: readStoredQualityPreference(),
	setPreference: (preference) => {
		writeMapQualityPreference(preference);
		set({ preference });
	},
}));
