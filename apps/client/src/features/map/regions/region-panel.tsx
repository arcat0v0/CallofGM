import {
	RegionData,
	resolveDifficultTerrainMultiplier,
	type DifficultTerrainBehavior,
	type RegionBehavior,
	type RegionTriggerAction,
	type RegionTriggerEvent,
	type SceneDoc,
} from "@cogm/shared";
import { useEffect, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LevelSelect } from "../toolbar/level-select";
import { getRuleComponent } from "@/rules/registry";
import { t, useI18nVersion } from "@/i18n";
import type { MapSession } from "../map-session";
import { ButtonRow, PanelShell, ToggleRow } from "../scene-tools/panel-parts";
import { useCollectionVersion } from "../scene-tools/use-observable";
import { editError } from "../edit/edit-tool";
import { NumberField } from "../edit/source-fields";
import { finishRegion, regionSettings } from "./region-tool";

function Options<T extends string>({ label, value, set, options }: {
	label: string; value: T; set(value: T): void; options: readonly (readonly [T, string])[];
}) {
	return <Select value={value} onValueChange={(next) => set(next as T)}>
		<SelectTrigger aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
		<SelectContent>{options.map(([value, title]) => <SelectItem key={value} value={value}>{title}</SelectItem>)}</SelectContent>
	</Select>;
}

export function RegionPanel({ session }: { session: MapSession }) {
	useI18nVersion();
	const settings = regionSettings(session.engine);
	const state = useSyncExternalStore(settings.subscribe, settings.get);
	useCollectionVersion(session, "regions");
	const region = state.selected ? session.store.getDoc("regions", state.selected) : undefined;
	if (!session.store.permissions.isGm) return null;
	return <PanelShell title="区域" label="区域">
		<div className="flex flex-wrap gap-2">
			<Button size="sm" variant={state.mode === "draw" ? "primary" : "outline"} onClick={() => settings.set({ mode: "draw" })}>绘制</Button>
			<Button size="sm" variant={state.mode === "select" ? "primary" : "outline"} onClick={() => settings.set({ mode: "select", points: [] })}>选择</Button>
		</div>
		<Options label="区域形状" value={state.kind} set={(kind) => settings.set({ kind, points: [] })}
			options={[["rect", "矩形"], ["ellipse", "椭圆"], ["polygon", "多边形"]]} />
		<ToggleRow label="吸附格心" checked={state.snap === "center"} onCheckedChange={(checked) => settings.set({ snap: checked ? "center" : "vertex" })} />
		{state.mode === "draw" && state.kind === "polygon" ? (
			<p className="text-md-on-surface-variant text-label-small">{t("map.region.polygonHint")}</p>
		) : null}
		{state.points.length >= 3 ? <Button size="sm" onClick={() => finishRegion(session.engine, session.store)}>完成多边形</Button> : null}
		{region ? <RegionForm key={region.id} region={region} session={session} /> : null}
	</PanelShell>;
}

const eventOptions: [RegionTriggerEvent, string][] = [["enter", "进入"], ["leave", "离开"], ["turnStart", "回合开始"], ["turnEnd", "回合结束"]];
const actionDefaults = {
	ruleAction: { type: "ruleAction", actionId: "", params: {} },
	damage: { type: "damage", amount: 1 },
	status: { type: "status", statusId: "", operation: "add" },
	teleport: { type: "teleport", x: 0, y: 0 },
	changeLevel: { type: "changeLevel", levelId: null },
	switchScene: { type: "switchScene", sceneId: "", confirm: true },
	showNote: { type: "showNote", noteId: "" },
} satisfies Record<RegionTriggerAction["type"], RegionTriggerAction>;

function RegionForm({ session, region }: { session: MapSession; region: SceneDoc<"regions"> }) {
	const [draft, set] = useState(region);
	useEffect(() => { set(region); }, [region]);
	const ruleId = session.host.getRuleId();
	const levels = session.store.getMapConfig()?.levels ?? [];
	const choices = ruleId ? getRuleComponent(ruleId)?.regionActions ?? [] : [];
	const updateBehavior = (index: number, behavior: RegionBehavior) =>
		set({ ...draft, behaviors: draft.behaviors.map((item, i) => i === index ? behavior : item) });
	return <form className="flex flex-col gap-2" onSubmit={(event) => {
		event.preventDefault();
		const data = RegionData.safeParse(draft);
		if (!data.success) { toast.error("请检查区域高度与行为参数"); return; }
		void session.store.update("regions", [{ id: region.id, ...data.data, hidden: draft.hidden }]).catch(editError);
	}}>
		<div className="grid grid-cols-2 gap-2">
			{(["min", "max"] as const).map((field) => <label key={field}>
				{field === "min" ? "最低高度" : "最高高度"}
				<Input type="number" step="any" value={draft.elevation[field] ?? ""} onChange={(event) =>
					set({ ...draft, elevation: { ...draft.elevation, [field]: event.target.value === "" ? null : event.target.valueAsNumber } })} />
			</label>)}
		</div>
		<ToggleRow label="仅 GM 可见" checked={draft.hidden} onCheckedChange={(hidden) => set({ ...draft, hidden })} />
		{draft.behaviors.map((behavior, index) => <fieldset key={index} className="flex flex-col gap-2 rounded-lg border border-border p-2">
			{behavior.type === "difficultTerrain" ? (
				<DifficultTerrainFields
					behavior={behavior}
					set={(next) => updateBehavior(index, next)}
				/>
			) : null}
			{behavior.type === "changeLevel" && <LevelSelect label="楼梯目标楼层" levels={levels} value={behavior.levelId}
				onChange={(levelId) => updateBehavior(index, { ...behavior, levelId: levelId ?? null })} />}
			{behavior.type === "suppressWeather" ? <span>屏蔽天气</span> : null}
			{behavior.type === "trigger" ? <>
				<div className="grid grid-cols-2 gap-1">{eventOptions.map(([event, label]) =>
					<ToggleRow key={event} label={label} checked={behavior.events.includes(event)} onCheckedChange={(on) =>
						updateBehavior(index, { ...behavior, events: on ? [...behavior.events, event] : behavior.events.filter((item) => item !== event) })} />)}</div>
				<ToggleRow label="仅触发一次" checked={behavior.once} onCheckedChange={(once) => updateBehavior(index, { ...behavior, once })} />
				<ToggleRow label="仅玩家棋子" checked={behavior.playersOnly} onCheckedChange={(playersOnly) => updateBehavior(index, { ...behavior, playersOnly })} />
				<Options label="触发动作" value={behavior.action.type} set={(value) => updateBehavior(index, { ...behavior, action: actionDefaults[value] })}
					options={[["ruleAction", "规则动作"], ["damage", "伤害"], ["status", "状态"], ["teleport", "传送"], ["changeLevel", "切换楼层"], ["switchScene", "切换场景"], ["showNote", "显示笔记"]]} />
				<ActionFields session={session} action={behavior.action} choices={choices} set={(action) => updateBehavior(index, { ...behavior, action })} />
			</> : null}
			<Button type="button" variant="outline" size="sm" onClick={() => set({ ...draft, behaviors: draft.behaviors.filter((_, i) => i !== index) })}>移除行为</Button>
		</fieldset>)}
		<div className="flex flex-wrap gap-1">
			<Button type="button" variant="outline" size="sm" onClick={() => set({ ...draft, behaviors: [...draft.behaviors, { type: "difficultTerrain", multiplier: 2, modeMultipliers: { walk: 2, fly: 1 } }] })}>添加困难地形</Button>
			<Button type="button" variant="outline" size="sm" onClick={() => set({ ...draft, behaviors: [...draft.behaviors, { type: "trigger", events: ["enter"], action: actionDefaults.teleport, once: false, playersOnly: false }] })}>添加触发器</Button>
			{levels.length > 0 && <Button type="button" variant="outline" size="sm" onClick={() =>
				set({ ...draft, behaviors: [...draft.behaviors, { type: "changeLevel", levelId: levels[0]!.id }] })}>添加楼梯</Button>}
			<Button type="button" variant="outline" size="sm" onClick={() => set({ ...draft, behaviors: [...draft.behaviors, { type: "suppressWeather" }] })}>添加天气屏蔽</Button>
		</div>
		<ButtonRow>
			<Button type="submit" size="sm">保存区域</Button>
			<Button type="button" size="sm" variant="outline" onClick={() => void session.store.remove("regions", [region.id]).catch(editError)}>删除区域</Button>
		</ButtonRow>
	</form>;
}

function DifficultTerrainFields({
	behavior,
	set,
}: {
	behavior: DifficultTerrainBehavior;
	set: (next: DifficultTerrainBehavior) => void;
}) {
	const walk = resolveDifficultTerrainMultiplier(behavior, "walk");
	const fly = resolveDifficultTerrainMultiplier(behavior, "fly");
	const flyBypass = fly === 1;
	return (
		<div className="flex flex-col gap-2">
			<div className="grid grid-cols-2 gap-2">
				<NumberField
					label={t("map.movement.regionWalkMultiplier")}
					value={walk}
					min={1}
					max={100}
					set={(nextWalk) =>
						set({
							...behavior,
							multiplier: nextWalk,
							modeMultipliers: {
								walk: nextWalk,
								fly,
							},
						})
					}
				/>
				<NumberField
					label={t("map.movement.regionFlyMultiplier")}
					value={fly}
					min={1}
					max={100}
					set={(nextFly) =>
						set({
							...behavior,
							multiplier: walk,
							modeMultipliers: {
								walk,
								fly: nextFly,
							},
						})
					}
				/>
			</div>
			<ToggleRow
				label={t("map.movement.regionFlyBypass")}
				checked={flyBypass}
				onCheckedChange={(checked) =>
					set({
						...behavior,
						multiplier: walk,
						modeMultipliers: {
							walk,
							fly: checked ? 1 : Math.max(2, walk),
						},
					})
				}
			/>
			<p className="text-md-on-surface-variant text-label-small">
				{t("map.movement.regionFlyBypassHint")}
			</p>
		</div>
	);
}

function ActionFields({ action, choices, set, session }: {
	action: RegionTriggerAction; choices: readonly { id: string; label: string }[]; set(action: RegionTriggerAction): void; session: MapSession;
}) {
	const idField = (label: string, value: string, change: (value: string) => void) =>
		<label>{label}<Input required value={value} onChange={(event) => change(event.target.value)} /></label>;
	const levels = session.store.getMapConfig()?.levels ?? [];
	switch (action.type) {
		case "changeLevel": return <LevelSelect label="目标楼层" levels={levels} value={action.levelId}
			onChange={(levelId) => set({ ...action, levelId: levelId ?? null })} />;
		case "ruleAction": return <Options label="规则动作" value={action.actionId} options={choices.map(({ id, label }) => [id, label])}
			set={(actionId) => set({ ...action, actionId, params: {} })} />;
		case "damage": return <>
			<NumberField label="伤害量" value={action.amount} set={(amount) => set({ ...action, amount })} />
			<label>伤害类型<Input value={action.damageType ?? ""} onChange={(event) => set({ ...action, damageType: event.target.value || undefined })} /></label>
		</>;
		case "status": return <>
			{idField("状态 ID", action.statusId, (statusId) => set({ ...action, statusId }))}
			<Options label="状态操作" value={action.operation} set={(operation) => set({ ...action, operation })} options={[["add", "施加"], ["remove", "移除"]]} />
		</>;
		case "teleport": return <>
			<ToggleRow label="传送至区域" checked={action.regionId !== undefined} onCheckedChange={(on) =>
				set(on ? { type: "teleport", regionId: "" } : actionDefaults.teleport)} />
			{action.regionId !== undefined
				? <Options label="目标区域" value={action.regionId} options={(session.store.getRegionsAcrossLevels?.() ?? session.store.getDocs("regions")).map(({ id, levelId }, i) => [id, `${levels.find((level) => level.id === levelId)?.name ?? "地面"} · 区域 ${i + 1}`])}
					set={(regionId) => set({ type: "teleport", regionId })} />
				: <>
					<LevelSelect label="目标楼层" levels={levels} value={action.levelId} sameLevel
						onChange={(levelId) => set({ ...action, levelId })} />
					<div className="grid grid-cols-2 gap-2"><NumberField label="目标 X" value={action.x ?? 0} set={(x) => set({ ...action, x })} />
						<NumberField label="目标 Y" value={action.y ?? 0} set={(y) => set({ ...action, y })} /></div>
				</>}
		</>;
		case "switchScene": return <>{idField("目标场景 ID", action.sceneId, (sceneId) => set({ ...action, sceneId }))}
			<ToggleRow label="切换前由 GM 确认" checked={action.confirm} onCheckedChange={(confirm) => set({ ...action, confirm })} /></>;
		case "showNote": return <Options label="目标笔记" value={action.noteId} options={session.store.getDocs("notes").map(({ id, label }) => [id, label || id])}
			set={(noteId) => set({ ...action, noteId })} />;
	}
}
