import type { MapConfig, MapLevel } from "@cogm/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { BackgroundStep } from "@/features/gm-modules/map-wizard/background-step";
import { t } from "@/i18n";
import { ToggleRow } from "../scene-tools/panel-parts";

export function LevelSettings({ config, commit }: {
	config: MapConfig;
	commit(update: (current: MapConfig) => MapConfig | null): void;
}) {
	const [editing, edit] = useState<string | null>(null);
	function move(id: string, by: number) {
		commit((current) => {
			const levels = [...current.levels];
			const index = levels.findIndex((level) => level.id === id);
			const next = index + by;
			if (index < 0 || next < 0 || next >= levels.length) return null;
			[levels[index], levels[next]] = [levels[next]!, levels[index]!];
			return { ...current, levels };
		});
	}

	return <fieldset className="flex flex-col gap-2">
		<legend className="text-label-medium">{t("map.level.title")}</legend>
		{config.levels.map((level, index) => <div key={level.id} className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center gap-1">
				<Button size="sm" variant="outline" onClick={() => edit(editing === level.id ? null : level.id)}>{level.name}</Button>
				<Button size="sm" variant="text" aria-label={t("map.level.up")} disabled={index === 0} onClick={() => move(level.id, -1)}>↑</Button>
				<Button size="sm" variant="text" aria-label={t("map.level.down")} disabled={index === config.levels.length - 1} onClick={() => move(level.id, 1)}>↓</Button>
			</div>
			{editing === level.id && <LevelForm level={level}
				save={(next) => {
					commit((current) => ({ ...current, levels: current.levels.map((item) => item.id === next.id ? next : item) }));
					edit(null);
				}}
				remove={() => {
					commit((current) => ({ ...current, levels: current.levels.filter(({ id }) => id !== level.id) }));
					edit(null);
				}} />}
		</div>)}
		<Button size="sm" variant="outline" disabled={config.levels.length >= 32} onClick={() => {
			const id = crypto.randomUUID();
			commit((current) => {
				const bottom = Math.min(current.levels.at(-1)?.top ?? 0, 9999);
				const level = { id, name: t("map.level.newName"), bottom, top: Math.min(10000, bottom + 10) };
				return { ...current, levels: [...current.levels, level] };
			});
			edit(id);
		}}>{t("map.level.add")}</Button>
		{config.levels.length > 0 && <ToggleRow label={t("map.level.showBelow")} checked={config.showLowerLevels}
			onCheckedChange={(showLowerLevels) => commit((current) => ({ ...current, showLowerLevels }))} />}
	</fieldset>;
}

function LevelForm({ level, save, remove }: { level: MapLevel; save(level: MapLevel): void; remove(): void }) {
	const [draft, setDraft] = useState(level);
	const [confirm, setConfirm] = useState(false);
	return <form className="flex flex-col gap-2" onSubmit={(event) => {
		event.preventDefault();
		save(draft);
	}}>
		<Field><FieldLabel>{t("map.level.name")}
			<Input required maxLength={80} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
		</FieldLabel></Field>
		<div className="grid grid-cols-2 gap-2">
			{(["bottom", "top"] as const).map((field) => <Field key={field}>
				<FieldLabel>{t(`map.level.${field}`)}
					<Input required type="number" min={-10000} max={10000} step="any"
						value={Number.isFinite(draft[field]) ? draft[field] : ""}
						onChange={(event) => setDraft({ ...draft, [field]: event.target.valueAsNumber })} />
				</FieldLabel>
			</Field>)}
		</div>
		<BackgroundStep scenes={[]} background={draft.background ?? null} onBackgroundChange={(background) => setDraft((current) => ({ ...current, background }))} />
		<div className="flex flex-wrap gap-2">
			<Button size="sm" type="submit" disabled={!(draft.bottom < draft.top) || !draft.name.trim()}>{t("map.level.save")}</Button>
			<Button size="sm" type="button" variant="outline" onClick={() => confirm ? remove() : setConfirm(true)}>
				{t(confirm ? "map.level.confirmRemove" : "map.level.remove")}
			</Button>
		</div>
	</form>;
}
