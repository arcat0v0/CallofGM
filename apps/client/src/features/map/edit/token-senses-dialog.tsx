import { ToggleRow } from "../scene-tools/panel-parts";
import { getRuleComponent } from "@/rules/registry";
import { TokenLight, TokenSight, TokenData, type SceneDoc } from "@cogm/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MapSession } from "../map-session";
import { editError } from "./edit-tool";
import { LightFields, SightFields } from "./source-fields";

export function TokenSensesDialog({ token, session, onClose }: { token: SceneDoc<"tokens">; session: MapSession; onClose(): void }) {
	const [sight, setSight] = useState(token.sight);
	const [detections, setDetections] = useState(token.detectionModes);
	const senses = getRuleComponent(session.host.getRuleId())?.senses;
	const [illusory, setIllusory] = useState(token.illusory ?? false);
	const [light, setLight] = useState(token.light);
	const [saving, setSaving] = useState(false);
	if (!session.store.permissions.isGm) return null;
	return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
		<DialogContent className="max-h-[90dvh] overflow-y-auto">
			<DialogHeader>
				<DialogTitle>视野与光照</DialogTitle>
				<DialogDescription>{token.name || "棋子设置"}</DialogDescription>
			</DialogHeader>
			<form className="flex flex-col gap-3" onSubmit={(event) => {
				event.preventDefault();
				const sightData = TokenSight.safeParse(sight);
				const lightData = TokenLight.safeParse(light);
				const detectionData = TokenData.shape.detectionModes.safeParse(detections);
				if (!sightData.success || !lightData.success || !detectionData.success) { toast.error("请检查视野及光照属性"); return; }
				setSaving(true);
				void session.store.update("tokens", [{ id: token.id, sight: sightData.data, light: lightData.data, detectionModes: detectionData.data, illusory }])
					.then(onClose).catch(editError).finally(() => setSaving(false));
			}}>
				<SightFields value={sight} set={setSight} senses={senses} detections={detections} setDetections={setDetections} />
				{senses?.vision.some(({ revealsIllusions }) => revealsIllusions) && <ToggleRow label="幻象棋子" checked={illusory} onCheckedChange={setIllusory} />}
				<LightFields value={light} set={setLight} />
				<Button disabled={saving} type="submit" size="sm">保存</Button>
			</form>
		</DialogContent>
	</Dialog>;
}
