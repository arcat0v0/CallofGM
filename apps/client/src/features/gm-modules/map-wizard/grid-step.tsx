import { defaultMapConfig } from "@cogm/shared";
import { useEffect, useState } from "react";
import { MapCanvas } from "@/features/map/map-canvas";
import { createAlignFeature } from "@/features/map/align";
import {
	createModuleEnvironment,
	createPreviewMapHost,
} from "@/features/map/host/module-host";
import type { MapSession } from "@/features/map/map-session";
import { ModuleSceneDocStore } from "@/features/map/store/module-scene-doc-store";
import { AlignPanel } from "./align-panel";
import { GridForm } from "./grid-form";
import {
	type GridDraft,
	tryBuildMapConfig,
	validateGrid,
	type WizardDraft,
} from "./wizard-model";

/**
 * 向导的实时预览：底图 + 网格画在真正的 `MapCanvas` 上。网格草稿每次合法就同步给存储，
 * 引擎只重绘网格（底图不变就不会重新加载）；两点对齐用的 `align` 工具也注册在这块画布上。
 */
export function useGridPreview(draft: WizardDraft, ruleId: string | null) {
	// 只在进入网格步骤时创建预览，后续草稿变化由下方 effect 同步。
	const [preview] = useState(() => {
		const align = createAlignFeature();
		const config =
			tryBuildMapConfig(draft) ??
			defaultMapConfig({ background: draft.background });
		const store = new ModuleSceneDocStore({
			sceneId: "wizard-preview",
			name: draft.name,
			config,
			request: async () => {
				throw new Error("The preview map has no documents");
			},
		});
		const env = createModuleEnvironment({
			store,
			host: createPreviewMapHost(ruleId),
			extensions: align.extensions,
		});
		return { align, store, env };
	});

	useEffect(() => {
		const config = tryBuildMapConfig(draft);
		if (config) {
			preview.store.setMapConfig(config);
		}
	}, [draft, preview]);

	return preview;
}

/**
 * 步骤二：设置网格。左（手机在上）是真实地图预览，右（手机在下）是网格表单与两点对齐。
 */
export function GridStep({
	draft,
	ruleId,
	onChange,
}: {
	draft: WizardDraft;
	ruleId: string | null;
	onChange: (patch: Partial<Pick<WizardDraft, "grid" | "padding">>) => void;
}) {
	const preview = useGridPreview(draft, ruleId);
	const [session, setSession] = useState<MapSession | null>(null);
	const errors = validateGrid(draft.grid, draft.padding);

	function applyAlignment(
		result: Pick<GridDraft, "size" | "offsetX" | "offsetY">,
	) {
		onChange({ grid: { ...draft.grid, ...result } });
	}

	return (
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
			<div className="border-md-outline-variant/60 sticky top-0 z-10 h-56 overflow-hidden rounded-lg border sm:h-96 lg:h-[min(34rem,62dvh)]">
				<MapCanvas
					environment={preview.env}
					controls={false}
					onSession={setSession}
				/>
			</div>
			<GridForm
				value={{ grid: draft.grid, padding: draft.padding }}
				errors={errors}
				engine={session?.engine ?? null}
				onChange={onChange}
			>
				{draft.background ? (
					<AlignPanel
						align={preview.align.state}
						session={session}
						grid={draft.grid}
						onApply={applyAlignment}
					/>
				) : null}
			</GridForm>
		</div>
	);
}
