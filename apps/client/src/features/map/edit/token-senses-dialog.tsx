import { TokenLight, TokenSight, type SceneDoc } from "@cogm/shared";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { MapSession } from "../map-session";
import { editError } from "./edit-tool";
import { LightFields, SightFields } from "./source-fields";

export function TokenSensesDialog({ token, session, onClose }: { token: SceneDoc<"tokens">; session: MapSession; onClose(): void }) {
	const [sight, setSight] = useState(token.sight);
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
				if (!sightData.success || !lightData.success) { toast.error("请检查视野及光照属性"); return; }
				setSaving(true);
				void session.store.update("tokens", [{ id: token.id, sight: sightData.data, light: lightData.data }])
					.then(onClose).catch(editError).finally(() => setSaving(false));
			}}>
				<SightFields value={sight} set={setSight} />
				<LightFields value={light} set={setLight} />
				<Button disabled={saving} type="submit">保存</Button>
			</form>
		</DialogContent>
	</Dialog>;
}
