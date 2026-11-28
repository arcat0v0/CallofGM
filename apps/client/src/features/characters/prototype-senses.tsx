import { PrototypeToken, type RuleSenses, type CharacterDetailDto } from "@cogm/shared";
import { useEffect, useState } from "react";
import { LightFields, SightFields } from "@/features/map/edit/source-fields";
import { parsePrototypeToken } from "@/features/map/tokens/placement";

export function usePrototypeSenses(character: CharacterDetailDto) {
	const { kind, prototypeTokenJson } = character;
	const [override, set] = useState<PrototypeToken | undefined>(undefined);
	useEffect(() => { set(undefined); }, [character]);
	const value = override ?? parsePrototypeToken(prototypeTokenJson ?? null) ??
		PrototypeToken.parse({ disposition: kind === "npc" ? "hostile" : "neutral" });
	return { value, set, patch: () => PrototypeToken.optional().safeParse(override) };
}

export function PrototypeSensesFields({ editor, senses }: { editor: ReturnType<typeof usePrototypeSenses>; senses?: RuleSenses }) {
	const { value, set } = editor;
	return <>
		<SightFields value={value.sight} set={(sight) => set({ ...value, sight })} senses={senses} detections={value.detectionModes}
			setDetections={(detectionModes) => set({ ...value, detectionModes })} />
		<LightFields value={value.light} set={(light) => set({ ...value, light })} />
	</>;
}
