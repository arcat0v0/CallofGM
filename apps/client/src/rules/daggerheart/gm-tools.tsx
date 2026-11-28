import { daggerheart as dh } from "@cogm/shared";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
	FieldGroup,
	FieldLabel,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t, useI18nVersion } from "@/i18n";
import type { RuleTurnTrackerControlsProps } from "../types";
import { sendTool, SelectField, toolLabel } from "./gm-ui";
import { GmCards } from "./gm-cards";

const PublicTools = dh.RuleState.pick({ countdowns: true }).extend({
	fear: dh.RuleState.shape.fear.unwrap().optional(),
});
function publicTools(state: unknown) {
	const parsed = PublicTools.safeParse(
		state === null ? { fear: { current: 0, visibility: "public" } } : state,
	);
	return parsed.success ? parsed.data : null;
}
export function playerTrackerLabel(state: unknown) {
	const view = publicTools(state);
	if (view?.fear?.visibility === "public")
		return `${t("daggerheart.fear")} ${view.fear.current}/12`;
	return view?.countdowns.some((clock) => clock.visibility === "public")
		? t("daggerheart.countdowns")
		: null;
}

function FearEditor({ fear }: { fear: dh.RuleState["fear"] }) {
	const [operation, setOperation] = useState<"gain" | "spend">("gain");
	const [amount, setAmount] = useState("1");
	const [reason, setReason] = useState("");
	const valid =
		/^\d+$/.test(amount) &&
		Number(amount) >= 1 &&
		Number(amount) <= (operation === "spend" ? fear.current : 12) &&
		reason.trim();
	return (
		<FieldGroup className="gap-3">
			<h3 className="text-title-small">
				{t("daggerheart.fear")} {fear.current} / 12
			</h3>
			<SelectField
				name={toolLabel("visibility")}
				value={fear.visibility}
				options={dh.Visibility.options}
				change={(visibility) => sendTool("fear-visibility", { visibility })}
			/>
			<form
				className="flex flex-col gap-2"
				onSubmit={(event) => {
					event.preventDefault();
					if (valid)
						sendTool("fear-adjust", {
							operation,
							amount: Number(amount),
							reason,
						});
				}}
			>
				<FieldGroup className="grid grid-cols-2 gap-2">
					<SelectField
						name={toolLabel("operation")}
						value={operation}
						options={["gain", "spend"]}
						change={(value) => setOperation(value === "spend" ? value : "gain")}
					/>
					<Input
						type="number"
						min={1}
						max={12}
						aria-label={toolLabel("amount")}
						value={amount}
						onChange={(event) => setAmount(event.target.value)}
					/>
				</FieldGroup>
				<Input
					aria-label={toolLabel("reason")}
					placeholder={toolLabel("reason")}
					value={reason}
					maxLength={500}
					onChange={(event) => setReason(event.target.value)}
				/>
				<Button type="submit" disabled={!valid}>
					{toolLabel(operation)}
				</Button>
			</form>
		</FieldGroup>
	);
}

function CountdownForm({
	clock,
	close,
}: {
	clock?: dh.Countdown;
	close?: () => void;
}) {
	const [name, setName] = useState(clock?.name ?? "");
	const [max, setMax] = useState(String(clock?.max ?? 4));
	const [current, setCurrent] = useState(String(clock?.current ?? ""));
	const [type, setType] = useState<string>(clock?.type ?? "standard");
	const [visibility, setVisibility] = useState<string>(
		clock?.visibility ?? "public",
	);
	const [preset, setPreset] = useState<string>(
		clock?.dynamic.preset ?? "progress",
	);
	const [steps, setSteps] = useState<Record<string, string>>(
		Object.fromEntries(
			Object.entries(clock?.dynamic.steps ?? {}).map(([id, step]) => [
				id,
				String(step),
			]),
		),
	);
	const parsed = dh.CountdownInput.safeParse({
		name,
		max: Number(max),
		current: current === "" ? Number(max) : Number(current),
		type,
		visibility,
		dynamic: {
			preset,
			steps: Object.fromEntries(
				Object.entries(steps)
					.filter(([, value]) => value !== "")
					.map(([id, value]) => [id, Number(value)]),
			),
		},
	});
	return (
		<form
			className="flex flex-col gap-3"
			onSubmit={(event) => {
				event.preventDefault();
				if (!parsed.success) return;
				sendTool(clock ? "countdown-edit" : "countdown-create", {
					...parsed.data,
					id: clock?.id,
				});
				if (clock) close?.();
				else setName("");
			}}
		>
			<FieldGroup className="gap-2">
				<Input
					aria-label={toolLabel("name")}
					placeholder={toolLabel("name")}
					value={name}
					onChange={(event) => setName(event.target.value)}
				/>
				<FieldGroup className="grid grid-cols-2 gap-2">
					<SelectField
						name={toolLabel("type")}
						value={type}
						options={["standard", "dynamic", "looping"]}
						change={setType}
					/>
					<SelectField
						name={toolLabel("visibility")}
						value={visibility}
						options={dh.Visibility.options}
						change={setVisibility}
					/>
					<FieldLabel className="w-full flex-col">
						{toolLabel("current")}
						<Input
							type="number"
							min={0}
							value={current}
							onChange={(event) => setCurrent(event.target.value)}
						/>
					</FieldLabel>
					<FieldLabel className="w-full flex-col">
						{toolLabel("max")}
						<Input
							type="number"
							min={1}
							value={max}
							onChange={(event) => setMax(event.target.value)}
						/>
					</FieldLabel>
				</FieldGroup>
				{type === "dynamic" && (
					<FieldSet className="gap-2">
						<FieldLegend>{toolLabel("dynamicSteps")}</FieldLegend>
						<SelectField
							name={toolLabel("preset")}
							value={preset}
							options={["progress", "consequence"]}
							change={setPreset}
						/>
						<FieldGroup className="grid grid-cols-2 gap-2">
							{dh.COUNTDOWN_OUTCOMES.map((key) => (
								<FieldLabel key={key} className="w-full flex-col">
									{toolLabel(key)}
									<Input
										type="number"
										min={0}
										max={3}
										placeholder={t("common.default")}
										value={steps[key] ?? ""}
										onChange={(event) =>
											setSteps((old) => ({ ...old, [key]: event.target.value }))
										}
									/>
								</FieldLabel>
							))}
						</FieldGroup>
					</FieldSet>
				)}
			</FieldGroup>
			<div className="flex gap-2">
				<Button type="submit" disabled={!parsed.success}>
					{clock ? t("common.save") : toolLabel("create")}
				</Button>
				{close && (
					<Button type="button" variant="outline" onClick={close}>
						{t("common.cancel")}
					</Button>
				)}
			</div>
		</form>
	);
}

function Countdowns({ clocks, gm }: { clocks: dh.Countdown[]; gm: boolean }) {
	const [editing, setEditing] = useState<string | null>(null);
	return (
		<div className="flex flex-col gap-3">
			{clocks.length > 0 && (
				<ul className="flex flex-col gap-3">
					{clocks.map((clock) => (
						<li key={clock.id} className="flex flex-col gap-2">
							<p className="text-body-medium">
								{clock.name} ·{" "}
								<strong>
									{clock.current} / {clock.max}
								</strong>
								{gm ? ` · ${toolLabel(clock.visibility)}` : ""}
							</p>
							{gm && (
								<div className="flex flex-wrap gap-2">
									<Button
										type="button"
										size="sm"
										variant="outline"
										disabled={clock.current <= 0}
										onClick={() => sendTool("countdown-tick", { id: clock.id })}
									>
										{toolLabel("tick")}
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => setEditing(clock.id)}
									>
										{t("common.edit")}
									</Button>
									<Button
										type="button"
										size="sm"
										variant="outline"
										onClick={() => {
											sendTool("countdown-delete", { id: clock.id });
											if (editing === clock.id) setEditing(null);
										}}
									>
										{t("common.delete")}
									</Button>
								</div>
							)}
							{gm && editing === clock.id && (
								<CountdownForm
									key={JSON.stringify(clock)}
									clock={clock}
									close={() => setEditing(null)}
								/>
							)}
						</li>
					))}
				</ul>
			)}
			{gm && <CountdownForm />}
		</div>
	);
}

export function DaggerheartGmTools({
	isGm,
	ruleState,
	characters,
}: RuleTurnTrackerControlsProps) {
	useI18nVersion();
	if (!isGm) {
		const view = publicTools(ruleState);
		if (!view) return null;
		return (
			<section
				aria-label={toolLabel("publicTools")}
				className="flex flex-col gap-2"
			>
				{view.fear?.visibility === "public" && (
					<p>
						{t("daggerheart.fear")} {view.fear.current} / 12
					</p>
				)}
				<Countdowns
					clocks={view.countdowns.filter(
						(clock) => clock.visibility === "public",
					)}
					gm={false}
				/>
			</section>
		);
	}
	const state = dh.RuleState.safeParse(ruleState ?? {});
	if (!state.success) return null;
	return (
		<Tabs defaultValue="fear" className="min-w-0">
			<TabsList className="w-full">
				<TabsTrigger value="fear">{t("daggerheart.fear")}</TabsTrigger>
				<TabsTrigger value="countdowns">
					{t("daggerheart.countdowns")}
				</TabsTrigger>
				<TabsTrigger value="cards">{toolLabel("cards")}</TabsTrigger>
			</TabsList>
			<TabsContent value="fear">
				<FearEditor fear={state.data.fear} />
			</TabsContent>
			<TabsContent value="countdowns">
				<Countdowns clocks={state.data.countdowns} gm />
			</TabsContent>
			<TabsContent value="cards">
				<GmCards characters={characters} />
			</TabsContent>
		</Tabs>
	);
}
