import { BASIC_SENSES, type RuleSenses, type TokenDetectionMode, type TokenLight, type TokenSight } from "@cogm/shared";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LIGHT_ANIMATIONS } from "../lighting/light-model";
import { ToggleRow } from "../scene-tools/panel-parts";

export function NumberField({ label, value, set, min = 0, max = 100000, step = "any" }: {
	label: string; value: number; set(value: number): void; min?: number; max?: number; step?: number | "any";
}) {
	return <label className="flex min-w-0 flex-col gap-1 text-label-medium">
		{label}
		<Input type="number" required min={min} max={max} step={step} value={Number.isNaN(value) ? "" : value}
			onChange={(event) => set(event.target.valueAsNumber)} />
	</label>;
}

export function DarknessFields({ value, set }: { value: TokenLight["darkness"]; set(value: TokenLight["darkness"]): void }) {
	return <div className="grid grid-cols-2 gap-2">
		<NumberField label="最低黑暗等级" max={1} step={0.01} value={value.min} set={(min) => set({ ...value, min })} />
		<NumberField label="最高黑暗等级" max={1} step={0.01} value={value.max} set={(max) => set({ ...value, max })} />
	</div>;
}

export function LightFields({ value, set }: { value: TokenLight; set(value: TokenLight): void }) {
	const animationLabels = ["火把", "脉冲", "色彩循环", "波纹", "雾气", "日芒", "火焰闪烁", "幽灵"];
	return <>
		<div className="grid grid-cols-2 gap-2">
			<NumberField label="亮光半径" value={value.bright} set={(bright) => set({ ...value, bright })} />
			<NumberField label="昏暗半径" value={value.dim} set={(dim) => set({ ...value, dim })} />
			<NumberField label="光束角度" min={1} max={360} value={value.angle} set={(angle) => set({ ...value, angle })} />
			<NumberField label="透明度" max={1} step={0.01} value={value.alpha} set={(alpha) => set({ ...value, alpha })} />
			<NumberField label="发光度（负值为黑暗）" min={-1} max={1} step={0.01} value={value.luminosity} set={(luminosity) => set({ ...value, luminosity })} />
			<label className="flex flex-col gap-1 text-label-medium">
				颜色
				<Input type="color" value={value.color ?? "#ffffff"} onChange={(e) => set({ ...value, color: e.target.value })} />
			</label>
		</div>
		<Select value={value.animation.type} onValueChange={(type) => set({ ...value, animation: { ...value.animation, type } })}>
			<SelectTrigger aria-label="光照动画"><SelectValue /></SelectTrigger>
			<SelectContent>
				<SelectItem value="none">无动画</SelectItem>
				{LIGHT_ANIMATIONS.map((type, index) => <SelectItem key={type} value={type}>{animationLabels[index]}</SelectItem>)}
			</SelectContent>
		</Select>
		<div className="grid grid-cols-2 gap-2">
			<NumberField label="动画速度" max={10} value={value.animation.speed} set={(speed) => set({ ...value, animation: { ...value.animation, speed } })} />
			<NumberField label="动画强度" max={10} value={value.animation.intensity} set={(intensity) => set({ ...value, animation: { ...value.animation, intensity } })} />
		</div>
		<DarknessFields value={value.darkness} set={(darkness) => set({ ...value, darkness })} />
		<ToggleRow label="墙体阻挡" checked={value.walls} onCheckedChange={(walls) => set({ ...value, walls })} />
	</>;
}

export function SightFields({ value, set, senses = BASIC_SENSES, detections = [], setDetections }: {
	value: TokenSight; set(value: TokenSight): void; senses?: RuleSenses;
	detections?: readonly TokenDetectionMode[]; setDetections?(value: TokenDetectionMode[]): void;
}) {
	return <>
		<Select value={senses.vision.some(({ id }) => id === value.visionMode) ? value.visionMode : "basic"}
			onValueChange={(visionMode) => set({ ...value, visionMode })}>
			<SelectTrigger aria-label="视觉类型"><SelectValue /></SelectTrigger>
			<SelectContent>{senses.vision.map(({ id, label }) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
		</Select>
		{setDetections && senses.detection.map(({ id, label }) => {
			const mode = detections.find((item) => item.id === id) ?? { id, range: 0, enabled: false };
			const update = (next: TokenDetectionMode) => setDetections([...detections.filter((item) => item.id !== id), next]);
			return <div key={id} className="grid gap-1">
				<ToggleRow label={label} checked={mode.enabled} onCheckedChange={(enabled) => update({ ...mode, enabled })} />
				{mode.enabled && <NumberField label={`${label}距离`} value={mode.range} set={(range) => update({ ...mode, range })} />}
			</div>;
		})}
		<ToggleRow label="开启视野" checked={value.enabled} onCheckedChange={(enabled) => set({ ...value, enabled })} />
		<div className="grid grid-cols-2 gap-2">
			<NumberField label="视野距离" value={value.range} set={(range) => set({ ...value, range })} />
			<NumberField label="视野角度" min={1} max={360} value={value.angle} set={(angle) => set({ ...value, angle })} />
		</div>
	</>;
}
