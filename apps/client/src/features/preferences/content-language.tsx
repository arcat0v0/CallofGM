import { create } from "zustand";
import { Toggle } from "@/components/ui/toggle";
import { t, useI18nVersion } from "@/i18n";
import { useIdentityStore } from "@/stores/identity-store";

const storageKey = (id: string) => "cogm.contentOriginal." + id;
const useOverrides = create<{
	values: Record<string, boolean>;
	setOriginal(id: string, original: boolean): void;
}>((set) => ({
	values: {},
	setOriginal(id, original) {
		try { localStorage.setItem(storageKey(id), String(original)); } catch {}
		set(({ values }) => ({ values: { ...values, [id]: original } }));
	},
}));

export function contentViewer(
	{ account, playerId }: ReturnType<typeof useIdentityStore.getState>,
): string {
	return account ? "user:" + account.userId : "guest:" + (playerId ?? "anonymous");
}

function resolveOriginal(id: string, values: Record<string, boolean>) {
	if (Object.hasOwn(values, id)) return values[id] === true;
	try { return localStorage.getItem(storageKey(id)) === "true"; } catch { return false; }
}

export function readContentOriginal() {
	return resolveOriginal(contentViewer(useIdentityStore.getState()), useOverrides.getState().values);
}

export function useContentOriginal() {
	const viewer = useIdentityStore(contentViewer);
	return useOverrides(({ values }) => resolveOriginal(viewer, values));
}

export function ContentLanguageToggle({ disabled }: { disabled?: boolean }) {
	useI18nVersion();
	const viewer = useIdentityStore(contentViewer);
	const original = useContentOriginal();
	const setOriginal = useOverrides((state) => state.setOriginal);
	return (
		<Toggle
			variant="outline"
			pressed={original}
			onPressedChange={(value) => setOriginal(viewer, value)}
			disabled={disabled}
		>
			{t("contentLibrary.showOriginal")}
		</Toggle>
	);
}
