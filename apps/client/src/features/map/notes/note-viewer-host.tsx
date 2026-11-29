import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { HandoutLibrary } from "@/features/session-live/handout-library";
import { HandoutPreview } from "@/features/session-live/handout-preview";
import { t, useI18nVersion } from "@/i18n";
import { useExternalList } from "../host/use-external-list";
import { useMapSession } from "../map-session";
import { Observable } from "../scene-tools/settings";
import { useObservable } from "../scene-tools/use-observable";
import { grantedHandoutIds, noteAction, type NoteDoc } from "./note-visibility";

/** 没有会话时占位，保持 hook 调用顺序稳定 */
const EMPTY_OBSERVABLE = new Observable();

/**
 * 点击地图上的笔记后的查看器：
 * - 关联了情报的笔记，玩家用既有的情报库查看器打开（会标记已读），GM 用情报预览直接看；
 * - 普通笔记显示标题与说明文字。
 * 笔记图标的点击由渲染器转成 `NoteSettings.requestOpen`，这里只负责呈现。
 */
export function NoteViewerHost() {
	useI18nVersion();
	const session = useMapSession();
	const isGm = session?.store.permissions.isGm ?? false;
	const granted = useExternalList(session?.host.handouts.granted);
	const catalog = useExternalList(session?.host.handouts.catalog);
	const [open, setOpen] = useState<NoteDoc | null>(null);
	const settings = session?.sceneTools.note;
	const request = settings?.openRequest ?? null;
	useObservable(settings ?? EMPTY_OBSERVABLE);

	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在新的打开请求到来时响应
	useEffect(() => {
		if (!session || !request) {
			return;
		}
		const note = session.store.getDoc("notes", request.id);
		setOpen(note ?? null);
	}, [request?.nonce]);

	// 场景切换或笔记被删除时收起
	useEffect(() => {
		if (!session || !open) {
			return;
		}
		return session.store.subscribe((change) => {
			if (
				change.type === "reset" ||
				(change.type === "docs" &&
					change.collection === "notes" &&
					change.removedIds.includes(open.id))
			) {
				setOpen(null);
			}
		});
	}, [session, open]);

	if (!open) {
		return null;
	}
	const viewer = { isGm, grantedHandoutIds: grantedHandoutIds(granted) };
	const action = noteAction(open, viewer);
	const close = (next: boolean) => {
		if (!next) {
			setOpen(null);
		}
	};

	if (action.type === "handout") {
		const grant = granted.find((item) => item.handout.id === action.handoutId);
		if (!isGm && grant) {
			return <HandoutLibrary handouts={[grant]} open onOpenChange={close} />;
		}
		const handout = catalog.find((item) => item.id === action.handoutId);
		return (
			<Dialog open onOpenChange={close}>
				<DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-lg flex-col">
					<DialogHeader>
						<DialogTitle>{handout?.title ?? open.label}</DialogTitle>
						<DialogDescription>
							{isGm ? t("map.note.gmPreview") : t("map.note.handoutMissing")}
						</DialogDescription>
					</DialogHeader>
					{handout ? (
						<div className="min-h-0 flex-1 overflow-y-auto">
							<HandoutPreview
								title={handout.title}
								content={handout.content}
								imageAssetId={handout.imageAssetId}
								variant="detail"
							/>
						</div>
					) : null}
					<DialogFooter>
						<Button type="button" variant="tonal" onClick={() => setOpen(null)}>
							{t("common.close")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		);
	}

	return (
		<Dialog open onOpenChange={close}>
			<DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-md flex-col">
				<DialogHeader>
					<DialogTitle>{open.label.trim() || t("map.note.untitled")}</DialogTitle>
					<DialogDescription className="sr-only">
						{t("map.note.title")}
					</DialogDescription>
				</DialogHeader>
				{open.hidden ? (
					<Badge variant="soft" tone="warning" size="sm" className="self-start">
						{t("map.note.hidden")}
					</Badge>
				) : null}
				<p className="min-h-0 flex-1 overflow-y-auto text-body-large whitespace-pre-wrap">
					{open.text}
				</p>
				<DialogFooter>
					<Button type="button" variant="tonal" onClick={() => setOpen(null)}>
						{t("common.close")}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
