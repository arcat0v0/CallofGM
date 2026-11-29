import {
	type SetExpressionCommand,
	type StageComposition,
	type StagePortraitItem,
	type StagePresetDto,
	type StagePresetsResponse,
} from "@cogm/shared";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import {
	addCharacterToComposition,
	applyQuickPreset,
	clampStageScale,
	clampStageX,
	clampStageY,
	materializeComposition,
	removeCharacterFromComposition,
	reorderLayerInComposition,
	stageCompositionsEqual,
	type StageQuickPresetId,
} from "@/features/session-stage/portrait-layout";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { sendSessionCommand } from "@/lib/session-socket";
import { usePlayStore } from "@/stores/play-store";
import { type LoadedTheme, loadTheme } from "@/themes/runtime/loader";

type PreviewMode = "director" | "player-desktop" | "player-mobile";
type PreviewSource = "draft" | "live";
type LayerAction = Parameters<typeof reorderLayerInComposition>[2];
type Transform = Partial<
	Pick<StagePortraitItem, "x" | "y" | "scale" | "flipX">
>;
const NO_EXPRESSIONS: Record<string, string> = {};

function expressionsFor(
	composition: StageComposition,
	draft: Record<string, string>,
): SetExpressionCommand[] {
	return composition.items.flatMap(({ characterId }) => {
		const expressionKey = draft[characterId];
		return expressionKey ? [{ characterId, expressionKey }] : [];
	});
}

function changeCount(draft: StageComposition, live: StageComposition) {
	const liveItems = new Map(live.items.map((item) => [item.characterId, item]));
	const draftIds = new Set(draft.items.map((item) => item.characterId));
	const liveOrder = live.items
		.filter((item) => draftIds.has(item.characterId))
		.sort((a, b) => a.zIndex - b.zIndex);
	const draftOrder = draft.items
		.filter((item) => liveItems.has(item.characterId))
		.sort((a, b) => a.zIndex - b.zIndex);
	const reordered = new Set(
		draftOrder
			.filter(
				(item, index) => item.characterId !== liveOrder[index]?.characterId,
			)
			.map((item) => item.characterId),
	);
	let count = Number(draft.emphasizeSpeaker !== live.emphasizeSpeaker);
	for (const item of draft.items) {
		const previous = liveItems.get(item.characterId);
		if (
			!previous ||
			previous.x !== item.x ||
			previous.y !== item.y ||
			previous.scale !== item.scale ||
			Boolean(previous.flipX) !== Boolean(item.flipX) ||
			reordered.has(item.characterId)
		)
			count++;
		liveItems.delete(item.characterId);
	}
	return count + liveItems.size;
}

type StagePublication = {
	commandId: string;
	revision: number;
	composition: StageComposition;
	expressions: SetExpressionCommand[];
	confirm: "publish" | "enable" | undefined;
};

function useStageDirector() {
	const state = usePlayStore(
		useShallow((s) => ({
			sessionId: s.sessionId,
			status: s.status,
			phase: s.phase,
			scene: s.scene,
			isMapScene: s.mapScene !== null,
			connected: s.connected,
			lastRejection: s.lastRejection,
			catalogScenes: s.catalogScenes,
			themeId: s.themeId,
			characters: s.characters,
			messages: s.messages,
			portraitLayout: s.portraitLayout,
			portraitScale: s.portraitScale,
			stageComposition: s.stageComposition,
			stagePresets: s.stagePresets,
			stageDraft: s.stageDraft,
			stageExpressionDraft: s.stageExpressionDraft,
			stageDraftBaseRevision: s.stageDraftBaseRevision,
			stageLiveRevision: s.stageLiveRevision,
			stageLiveSync: s.stageLiveSync,
			setStageDraft: s.setStageDraft,
			setStageExpressionDraft: s.setStageExpressionDraft,
			clearStageDraft: s.clearStageDraft,
			setStageLiveSync: s.setStageLiveSync,
			setStagePresets: s.setStagePresets,
		})),
	);
	const {
		sessionId,
		status,
		characters,
		portraitLayout,
		portraitScale,
		stageComposition,
		stageDraft,
		stageExpressionDraft,
		stageDraftBaseRevision,
		stageLiveRevision,
		stageLiveSync,
		setStageDraft,
		setStageExpressionDraft,
		clearStageDraft,
		setStageLiveSync,
		setStagePresets,
	} = state;
	const ended = status === "ended";
	const [selectedId, select] = useState<string | null>(null);
	const [fineTuneOpen, setFineTuneOpen] = useState(false);
	const [peekRequested, setPeekRequested] = useState(false);
	const [previewMode, setPreviewMode] = useState<PreviewMode>("director");
	const [previewSource, setPreviewSource] = useState<PreviewSource>("live");
	const [previewSceneId, setPreviewSceneId] = useState<string | null>(null);
	const [previewOverlays, setPreviewOverlays] = useState({
		hud: true,
		nameplate: true,
		dialogue: true,
		chatGuide: true,
	});
	const [directorRefs, setDirectorRefs] = useState({
		nameplate: false,
		hud: false,
	});
	const [liveSyncConfirmOpen, setLiveSyncConfirmOpen] = useState(false);
	const [loadedTheme, setLoadedTheme] = useState<LoadedTheme | null>(null);
	const [presetSaving, setPresetSaving] = useState(false);
	const presetRequest = useRef(false);
	const [conflictDismissedRev, setConflictDismissedRev] = useState(0);
	const publications = useRef<StagePublication[]>([]);

	const isPlayerPreview = previewMode !== "director";
	const themeId =
		typeof window !== "undefined" &&
		new URLSearchParams(window.location.search).get("theme") === "default"
			? null
			: state.themeId;
	const playerTheme =
		isPlayerPreview && themeId && loadedTheme?.id === themeId
			? loadedTheme
			: null;
	useEffect(() => {
		if (!isPlayerPreview || !themeId) return;
		let active = true;
		void loadTheme(themeId)
			.then((theme) => {
				if (active) setLoadedTheme(theme);
			})
			.catch(() => {
				if (active) setLoadedTheme(null);
			});
		return () => {
			active = false;
		};
	}, [isPlayerPreview, themeId]);

	const liveMaterialized = useMemo(
		() =>
			materializeComposition(
				characters,
				stageComposition,
				portraitLayout,
				portraitScale,
			),
		[characters, stageComposition, portraitLayout, portraitScale],
	);
	const draftComposition = stageDraft ?? liveMaterialized;
	const pendingExpressions = expressionsFor(
		draftComposition,
		stageExpressionDraft,
	);
	const hasUnsavedDraft =
		!ended &&
		(!stageCompositionsEqual(draftComposition, liveMaterialized) ||
			pendingExpressions.length > 0);
	const draftChangeCount = hasUnsavedDraft
		? Math.max(
				1,
				changeCount(draftComposition, liveMaterialized) +
					pendingExpressions.length,
			)
		: 0;
	const peekLive = hasUnsavedDraft && peekRequested && !isPlayerPreview;
	const showLive =
		ended ||
		peekLive ||
		(isPlayerPreview && (previewSource === "live" || !hasUnsavedDraft));
	const displayComposition = showLive ? liveMaterialized : draftComposition;
	const displayExpressions = showLive ? NO_EXPRESSIONS : stageExpressionDraft;
	const hasLiveConflict =
		hasUnsavedDraft &&
		stageLiveRevision > stageDraftBaseRevision &&
		conflictDismissedRev < stageLiveRevision;
	const canEditStage = !ended && !state.isMapScene && !peekLive && !isPlayerPreview;
	const selectedItem = draftComposition.items.find(
		(item) => item.characterId === selectedId,
	);
	const selectedCharacter = characters.find(
		(character) => character.characterId === selectedId,
	);
	const previewScene =
		state.catalogScenes.find((item) => item.id === previewSceneId) ??
		state.scene;

	function setPeekLive(peek: boolean) {
		setPeekRequested(peek);
		if (peek) setFineTuneOpen(false);
	}

	useEffect(() => {
		if (!hasUnsavedDraft) {
			setPeekRequested(false);
			setLiveSyncConfirmOpen(false);
			setPreviewSource("live");
		}
	}, [hasUnsavedDraft]);

	function setSelectedId(id: string | null) {
		select(id);
		if (id !== selectedId) setFineTuneOpen(false);
	}

	useEffect(() => {
		if (selectedId && !selectedItem) {
			select(null);
			setFineTuneOpen(false);
		}
	}, [selectedId, selectedItem]);

	useEffect(() => {
		publications.current = [];
	}, [sessionId, ended]);

	useEffect(() => {
		if (!state.connected) publications.current = [];
	}, [state.connected]);

	useEffect(() => {
		if (state.lastRejection) {
			publications.current = publications.current.filter(
				(publication) =>
					publication.commandId !== state.lastRejection?.commandId,
			);
		}
	}, [state.lastRejection]);

	useEffect(() => {
		const index = publications.current.findIndex(
			(receipt) =>
				stageLiveRevision > receipt.revision &&
				stageCompositionsEqual(liveMaterialized, receipt.composition) &&
				receipt.expressions.every(({ characterId, expressionKey }) =>
					characters.some(
						(character) =>
							character.characterId === characterId &&
							character.currentExpressionKey === expressionKey,
					),
				),
		);
		if (index < 0) return;
		const confirmed = publications.current.splice(0, index + 1).at(-1);
		// A local broadcast can arrive while the next drag or edit is in progress.
		if (stageDraftBaseRevision === confirmed?.revision)
			setConflictDismissedRev(stageLiveRevision);
		if (confirmed?.confirm === "enable" && !hasUnsavedDraft)
			setStageLiveSync(true);
		if (confirmed?.confirm) toast.success(t("gm.stageStudio.published"));
	}, [
		characters,
		hasUnsavedDraft,
		liveMaterialized,
		setStageLiveSync,
		stageDraftBaseRevision,
		stageLiveRevision,
	]);

	function sendComposition(
		next: StageComposition,
		draft: Record<string, string>,
		confirm?: StagePublication["confirm"],
	) {
		if (usePlayStore.getState().status === "ended") return false;
		const expressions = expressionsFor(next, draft);
		const commandId = sendSessionCommand("stage:layout", {
			layout: portraitLayout,
			scale: portraitScale,
			composition: next,
			...(expressions.length ? { expressions } : {}),
		});
		if (!commandId) {
			toast.error(t("chat.notConnected"));
			return false;
		}
		publications.current.push({
			commandId,
			revision: stageLiveRevision,
			composition: next,
			expressions,
			confirm,
		});
		return true;
	}

	function publishComposition(
		next = draftComposition,
		exprDraft = stageExpressionDraft,
	) {
		return canEditStage && sendComposition(next, exprDraft, "publish");
	}

	function handleChangeComposition(next: StageComposition) {
		if (!canEditStage) return;
		const sent = publications.current.at(-1);
		const matchesLive = stageCompositionsEqual(next, liveMaterialized);
		setStageDraft(
			matchesLive && (!sent || stageCompositionsEqual(next, sent.composition))
				? null
				: next,
		);
	}

	function handleCommitComposition(
		next: StageComposition,
		expressions = stageExpressionDraft,
	) {
		const lastSent = publications.current.at(-1);
		if (
			canEditStage &&
			stageLiveSync &&
			(!stageCompositionsEqual(
				next,
				lastSent?.composition ?? liveMaterialized,
			) ||
				expressionsFor(next, expressions).length)
		) {
			sendComposition(next, expressions);
		}
	}

	function applyComposition(next: StageComposition) {
		if (!canEditStage || stageCompositionsEqual(next, draftComposition)) return;
		const retained = Object.fromEntries(
			expressionsFor(next, stageExpressionDraft).map(
				({ characterId, expressionKey }) => [characterId, expressionKey],
			),
		);
		handleChangeComposition(next);
		if (
			Object.keys(stageExpressionDraft).length !== Object.keys(retained).length
		)
			setStageExpressionDraft(retained);
		handleCommitComposition(next, retained);
	}

	function handleChangeExpression(characterId: string, key: string | null) {
		if (
			!canEditStage ||
			!draftComposition.items.some((item) => item.characterId === characterId)
		)
			return;
		const character = characters.find(
			(item) => item.characterId === characterId,
		);
		if (!character) return;
		const liveKey =
			character.currentExpressionKey ??
			(
				character.portraits.find((portrait) => portrait.isDefault) ??
				character.portraits[0]
			)?.expressionKey;
		const sentKey = publications.current
			.flatMap((publication) => publication.expressions)
			.filter((expression) => expression.characterId === characterId)
			.at(-1)?.expressionKey;
		const next = { ...stageExpressionDraft };
		if (
			key &&
			(key !== liveKey || (sentKey && key !== sentKey)) &&
			character.portraits.some((portrait) => portrait.expressionKey === key)
		) {
			next[characterId] = key;
		} else {
			delete next[characterId];
		}
		setStageExpressionDraft(next);
		handleCommitComposition(draftComposition, next);
	}

	function discardDraft() {
		if (ended || isPlayerPreview) return;
		clearStageDraft();
		setPeekLive(false);
		setLiveSyncConfirmOpen(false);
	}

	function toggleCharacterOnStage(id: string) {
		if (!canEditStage) return;
		const onStage = draftComposition.items.some(
			(item) => item.characterId === id,
		);
		const next = onStage
			? removeCharacterFromComposition(draftComposition, id)
			: addCharacterToComposition(draftComposition, id);
		if (next === draftComposition) return;
		applyComposition(next);
		if (!onStage) setSelectedId(id);
		else if (id === selectedId) setSelectedId(null);
	}

	function updateSelectedItem(transform: Transform, commit = true) {
		if (!canEditStage || !selectedItem) return;
		const next = {
			...draftComposition,
			mode: "custom" as const,
			items: draftComposition.items.map((item) =>
				item === selectedItem ? { ...item, ...transform } : item,
			),
		};
		if (commit) applyComposition(next);
		else handleChangeComposition(next);
	}

	function reorderLayer(action: LayerAction) {
		if (!selectedId) return;
		applyComposition(
			reorderLayerInComposition(draftComposition, selectedId, action),
		);
	}

	function applyPreset(id: StageQuickPresetId) {
		applyComposition(applyQuickPreset(id, draftComposition, characters));
	}

	function loadPreset(preset: StagePresetDto) {
		if (!canEditStage) return;
		const next = materializeComposition(
			characters,
			preset.composition,
			portraitLayout,
			portraitScale,
		);
		applyComposition(next);
		setSelectedId(next.items[0]?.characterId ?? null);
		toast.success(t("gm.stageStudio.presetLoadedShort", { name: preset.name }));
	}

	async function changePreset(
		action: "save" | "overwrite" | "delete",
		name: string,
		id?: string,
	) {
		if (!canEditStage || !sessionId || presetRequest.current) return false;
		presetRequest.current = true;
		setPresetSaving(true);
		try {
			const path = `/gm/sessions/${encodeURIComponent(sessionId)}/stage-presets`;
			const result = await api<StagePresetsResponse>(
				action === "delete" && id ? `${path}/${encodeURIComponent(id)}` : path,
				action === "delete"
					? { method: "DELETE" }
					: {
							method: "POST",
							body: JSON.stringify({ id, name, composition: draftComposition }),
						},
			);
			if (usePlayStore.getState().sessionId !== sessionId) return false;
			setStagePresets(result.presets);
			const key =
				action === "save"
					? "presetSaved"
					: action === "overwrite"
						? "presetUpdated"
						: "presetDeleted";
			toast.success(t(`gm.stageStudio.${key}`, { name }));
			return true;
		} catch (error) {
			toast.error(
				errorText(
					error,
					action === "delete"
						? "gm.stageStudio.presetDeleteFailed"
						: "gm.stageStudio.presetSaveFailed",
				),
			);
			return false;
		} finally {
			presetRequest.current = false;
			setPresetSaving(false);
		}
	}

	function requestToggleLiveSync(enabled: boolean) {
		if (!canEditStage) return;
		if (enabled && hasUnsavedDraft) setLiveSyncConfirmOpen(true);
		else setStageLiveSync(enabled);
	}

	function confirmLiveSyncWithPublish() {
		if (!canEditStage || !liveSyncConfirmOpen) return;
		if (sendComposition(draftComposition, stageExpressionDraft, "enable")) {
			setLiveSyncConfirmOpen(false);
		}
	}

	function confirmLiveSyncWithDiscard() {
		if (!canEditStage || !liveSyncConfirmOpen) return;
		discardDraft();
		setStageLiveSync(true);
	}

	function enterPlayerPreview(
		mode: Exclude<PreviewMode, "director"> = "player-desktop",
	) {
		setPreviewSource(hasUnsavedDraft ? "draft" : "live");
		setPreviewMode(mode);
	}

	function exitPlayerPreview() {
		setPreviewMode("director");
		setPreviewSceneId(null);
	}

	function onKeyDown(event: KeyboardEvent) {
		const target =
			event.target instanceof Element ? event.target : document.activeElement;
		if (
			event.defaultPrevented ||
			target?.closest(
				'[data-slot="dialog-content"], [data-slot="alert-dialog-content"]',
			)
		)
			return;
		const inPopup = target?.closest(
			'[data-slot="select-content"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"]',
		);
		if (event.key === "Escape") {
			if (isPlayerPreview) exitPlayerPreview();
			else if (inPopup) return;
			else if (fineTuneOpen) setFineTuneOpen(false);
			else if (selectedId !== null) setSelectedId(null);
			else return;
			event.preventDefault();
			return;
		}
		if (
			!canEditStage ||
			inPopup ||
			target?.closest(
				'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="combobox"], [role="slider"]',
			)
		)
			return;
		if (
			(event.metaKey || event.ctrlKey) &&
			event.key === "Enter" &&
			hasUnsavedDraft &&
			!target?.closest("[data-gm-chat-composer]")
		) {
			event.preventDefault();
			publishComposition();
			return;
		}
		if (
			!selectedItem ||
			event.ctrlKey ||
			event.metaKey ||
			event.altKey ||
			target?.closest('[data-slot="gm-floating-window"]')
		)
			return;
		const step = event.shiftKey ? 5 : 1;
		switch (event.key.toLowerCase()) {
			case "arrowleft":
				updateSelectedItem({ x: clampStageX(selectedItem.x - step) });
				break;
			case "arrowright":
				updateSelectedItem({ x: clampStageX(selectedItem.x + step) });
				break;
			case "arrowup":
				updateSelectedItem({ y: clampStageY(selectedItem.y + step) });
				break;
			case "arrowdown":
				updateSelectedItem({ y: clampStageY(selectedItem.y - step) });
				break;
			case "f":
				updateSelectedItem({ flipX: !selectedItem.flipX });
				break;
			case "[":
				reorderLayer("backward");
				break;
			case "]":
				reorderLayer("forward");
				break;
			case "delete":
			case "backspace":
				toggleCharacterOnStage(selectedItem.characterId);
				break;
			default:
				return;
		}
		event.preventDefault();
	}

	const keyHandler = useRef(onKeyDown);
	keyHandler.current = onKeyDown;
	useEffect(() => {
		const handler = (event: KeyboardEvent) => keyHandler.current(event);
		window.addEventListener("keydown", handler, true);
		return () => window.removeEventListener("keydown", handler, true);
	}, []);

	return {
		...state,
		ended,
		selectedId,
		setSelectedId,
		selectedItem,
		selectedCharacter,
		fineTuneOpen,
		setFineTuneOpen,
		peekLive,
		setPeekLive,
		previewMode,
		setPreviewMode,
		isPlayerPreview,
		previewSource,
		setPreviewSource,
		previewSceneId,
		setPreviewSceneId,
		previewScene,
		previewOverlays,
		setPreviewOverlays,
		directorRefs,
		setDirectorRefs,
		liveSyncConfirmOpen,
		setLiveSyncConfirmOpen,
		playerTheme,
		presetSaving,
		conflictDismissedRev,
		setConflictDismissedRev,
		liveMaterialized,
		draftComposition,
		hasUnsavedDraft,
		draftChangeCount,
		displayComposition,
		displayExpressions,
		hasLiveConflict,
		canEditStage,
		publishComposition,
		handleChangeComposition,
		handleCommitComposition,
		handleChangeExpression,
		discardDraft,
		clearStage: () => applyPreset("clear"),
		toggleCharacterOnStage,
		updateSelectedItem,
		reorderLayer,
		applyPreset,
		loadPreset,
		savePreset: (name: string) => changePreset("save", name),
		overwritePreset: (preset: StagePresetDto) =>
			changePreset("overwrite", preset.name, preset.id),
		deletePreset: (preset: StagePresetDto) =>
			changePreset("delete", preset.name, preset.id),
		requestToggleLiveSync,
		confirmLiveSyncWithPublish,
		confirmLiveSyncWithDiscard,
		enterPlayerPreview,
		exitPlayerPreview,
	};
}

const GmStageContext = createContext<ReturnType<
	typeof useStageDirector
> | null>(null);

export function GmStageProvider({ children }: { children: ReactNode }) {
	const stage = useStageDirector();
	return (
		<GmStageContext.Provider value={stage}>{children}</GmStageContext.Provider>
	);
}

export function useOptionalGmStage() {
	return useContext(GmStageContext);
}

export function useGmStage() {
	const stage = useOptionalGmStage();
	if (!stage) throw new Error("useGmStage must be used inside GmStageProvider");
	return stage;
}
