import { Input } from "@/components/ui/input";
import {
	ContentPackFailureReport,
	type BundledContentPack,
	type ContentPackInstallResponse,
	type ContentPackDto,
} from "@cogm/shared";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen, Trash2, Upload } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ListSkeleton } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
	ContentPackReportDialog,
	type ContentPackReportView,
} from "@/features/admin/content-pack-report-dialog";
import { AdminShell } from "@/features/admin/admin-shell";
import {
	deleteContentPack,
	installRemoteContentPack,
	installBundledContentPack,
	listContentPacks,
	setContentPackEnabled,
	uploadContentPack,
} from "@/features/content-library/content-api";
import { t, useI18nVersion } from "@/i18n";
import { isApiError } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { requireAccount } from "@/lib/identity";

export const Route = createFileRoute("/admin/content-packs")({
	beforeLoad: () => requireAccount(["admin"]),
	component: AdminContentPacksPage,
});

function AdminContentPacksPage() {
	useI18nVersion();
	const [bundled, setBundled] = useState<BundledContentPack[]>([]);
	const [packs, setPacks] = useState<ContentPackDto[]>([]);
	const [loading, setLoading] = useState(true);
	const [uploading, setUploading] = useState(false);
	const [deleteId, setDeleteId] = useState<string | null>(null);
	const [report, setReport] = useState<ContentPackReportView | null>(null);
	const inputRef = useRef<HTMLInputElement>(null);

	const reload = useCallback(async (): Promise<void> => {
		setLoading(true);
		try {
			const result = await listContentPacks();
			setPacks(result.items);
			setBundled(result.bundled ?? []);
		} catch (error) {
			toast.error(errorText(error, "contentPacks.loadFailed"));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	async function install(perform: () => Promise<ContentPackInstallResponse>): Promise<void> {
		setUploading(true);
		try {
			const result = await perform();
			setReport({ kind: "installed", report: result.report });
			await reload();
		} catch (error) {
			const failure = isApiError(error)
				? ContentPackFailureReport.safeParse(
						(error.metadata as { report?: unknown } | undefined)?.report,
					)
				: null;
			if (isApiError(error) && failure?.success) {
				setReport({
					kind: "rejected",
					message: error.serverMessage || error.message,
					report: failure.data,
				});
			} else {
				toast.error(errorText(error, "contentPacks.installFailed"));
			}
		} finally {
			setUploading(false);
			if (inputRef.current) inputRef.current.value = "";
		}
	}

	async function handleToggle(pack: ContentPackDto, enabled: boolean, priority?: number) {
		try {
			const updated = await setContentPackEnabled(pack.id, enabled, priority);
			setPacks((current) =>
				current.map((item) => (item.id === updated.id ? updated : item)),
			);
		} catch (error) {
			toast.error(errorText(error, "contentPacks.toggleFailed"));
		}
	}

	async function handleDelete(): Promise<void> {
		const id = deleteId;
		setDeleteId(null);
		if (!id) return;
		try {
			await deleteContentPack(id);
			toast.success(t("contentPacks.deleted"));
			await reload();
		} catch (error) {
			toast.error(errorText(error, "contentPacks.deleteFailed"));
		}
	}

	const deleting = packs.find((pack) => pack.id === deleteId) ?? null;
	const uploadButton = (
		<Button
			type="button"
			variant="primary"
			disabled={uploading}
			onClick={() => inputRef.current?.click()}
		>
			<Upload />{" "}
			{uploading ? t("contentPacks.installing") : t("contentPacks.install")}
		</Button>
	);

	return (
		<AdminShell>
			<div className="flex flex-col gap-6">
				<PageHeader
					title={t("contentPacks.title")}
					description={t("contentPacks.description")}
					actions={
						<>
							<input
								ref={inputRef}
								type="file"
								accept=".cogmpack,.zip,.json,.jsonl,.ndjson,.yaml,.yml"
								className="hidden"
								multiple
								onChange={(event) => {
									const files = Array.from(event.target.files ?? []);
									if (files.length) void install(() => uploadContentPack(files));
								}}
							/>
							{bundled.map((pack) => (
								<Button
									key={pack.id}
									type="button"
									variant="tertiarySoft"
									disabled={uploading}
									onClick={() => void install(() => installBundledContentPack(pack.id))}
								>
									{t("contentPacks.installBundled", { name: pack.name })}
								</Button>
							))}
							<Button
								type="button"
								variant="tertiarySoft"
								disabled={uploading || packs.some(({ id }) => id === "dnd5r-srd-chm")}
								onClick={() => void install(() => installRemoteContentPack("dnd5r-srd-chm"))}
							>
								{t("contentPacks.installDndChm")}
							</Button>
							{uploadButton}
							<Button
								type="button"
								variant="tertiarySoft"
								disabled={uploading}
								onClick={() => void install(() => installRemoteContentPack("daggerheart-srd"))}
							>
								{t("contentPacks.installDaggerheart")}
							</Button>
						</>
					}
				/>

				{loading ? (
					<ListSkeleton rows={3} />
				) : packs.length === 0 ? (
					<EmptyState
						icon={BookOpen}
						title={t("contentPacks.emptyTitle")}
						description={t("contentPacks.emptyDescription")}
						action={uploadButton}
					/>
				) : (
					<div className="flex flex-col gap-3">
						<span className="text-foreground-secondary text-label-large">
							{t("contentPacks.count", { count: packs.length })}
						</span>
						<div className="overflow-hidden rounded-2xl bg-md-surface-container">
							{packs.map((pack) => (
								<article
									key={pack.id}
									className="border-separator-secondary/60 flex flex-col items-start gap-4 border-b p-4 last:border-b-0 sm:flex-row"
								>
									<div className="flex w-full min-w-0 flex-1 flex-col gap-1">
										<div className="flex flex-wrap items-center gap-2">
											<h2 className="text-foreground truncate font-sans text-title-medium-emph">
												{pack.name}
											</h2>
											<Badge variant="soft" size="sm">
												v{pack.version}
											</Badge>
											<Badge
												variant="soft"
												size="sm"
												className="bg-md-tertiary-container text-md-on-tertiary-container"
											>
												{pack.ruleId}
											</Badge>
											<Badge variant="soft" size="sm">
												{pack.language}
											</Badge>
											{pack.kind === "language-overlay" ? (
												<Badge variant="soft" tone="warning" size="sm">
													{t("contentPacks.overlayOf", {
														id: pack.overlayOf ?? "",
													})}
												</Badge>
											) : null}
										</div>
										<div className="text-foreground-tertiary truncate text-body-small">
											{pack.id}
										</div>
										{pack.description ? (
											<p className="text-foreground-secondary line-clamp-2 text-body-small">
												{pack.description}
											</p>
										) : null}
										<div className="text-foreground-tertiary flex flex-wrap items-center gap-x-3 gap-y-1 text-label-small">
											<span>
												{t("contentPacks.entryCount", {
													count: pack.entryCount,
												})}
											</span>
											<span>
												{pack.license.url ? (
													<a
														href={pack.license.url}
														target="_blank"
														rel="noreferrer"
														className="text-foreground-link underline-offset-2 hover:underline"
													>
														{pack.license.name}
													</a>
												) : (
													pack.license.name
												)}
											</span>
											{pack.source ? <span>{pack.source.name}</span> : null}
											{pack.license.srdUrl && (
												<a
													href={pack.license.srdUrl}
													target="_blank"
													rel="noreferrer"
													className="text-foreground-link underline-offset-2 hover:underline"
												>
													{t("contentPacks.srd")}
												</a>
											)}
											<span className="font-mono">
												{pack.digest.slice(0, 19)}…
											</span>
										</div>
										{pack.conversion && (
											<details className="text-body-small">
												<summary>{t("contentPacks.conversionDetails")}</summary>
												<p className="whitespace-pre-line">
													{pack.license.attribution}
												</p>
												<p>{pack.source?.revision}</p>
												<ul>
													{Object.entries(pack.conversion.countsByType).map(
														([kind, count]) => (
															<li key={kind}>
																{kind} · {count}
															</li>
														),
													)}
												</ul>
												{pack.conversion.failures.length > 0 && (
													<ul>
														{pack.conversion.failures.map((item, index) => (
															<li key={index}>
																{item.type} · {item.name} · {item.reason}
															</li>
														))}
													</ul>
												)}
											</details>
										)}
									</div>
									<div className="flex shrink-0 items-center gap-3">
										{pack.kind === "language-overlay" ? (
											<form onSubmit={(event) => {
												event.preventDefault();
												const input = event.currentTarget.elements.namedItem("priority") as HTMLInputElement;
												void handleToggle(pack, pack.enabled, input.valueAsNumber);
											}} className="flex items-center gap-1">
												<Input key={pack.priority} type="number" name="priority" required min={-10000} max={10000}
													defaultValue={pack.priority ?? 0} className="w-20"
													aria-label={t("contentPacks.priority")} />
												<Button type="submit" size="sm" variant="outline">{t("common.save")}</Button>
											</form>
										) : null}
										<Switch
											checked={pack.enabled}
										disabled={pack.required}
											aria-label={t("contentPacks.enabledToggle", {
												name: pack.name,
											})}
											onCheckedChange={(checked) =>
												void handleToggle(pack, Boolean(checked))
											}
										/>
										<Button
											type="button"
											size="icon-sm"
											variant="ghost"
											aria-label={`${t("contentPacks.delete")} ${pack.name}`}
											disabled={pack.required}
										onClick={() => setDeleteId(pack.id)}
										>
											<Trash2 />
										</Button>
									</div>
								</article>
							))}
						</div>
					</div>
				)}
			</div>
			<ContentPackReportDialog view={report} onClose={() => setReport(null)} />
			<ConfirmDialog
				open={deleteId !== null}
				onOpenChange={(open) => !open && setDeleteId(null)}
				icon={Trash2}
				confirmIcon={Trash2}
				title={t("contentPacks.delete")}
				description={
					deleting
						? t("contentPacks.deleteDescription", { name: deleting.name })
						: ""
				}
				confirmLabel={t("contentPacks.deleteConfirm")}
				onConfirm={() => void handleDelete()}
			/>
		</AdminShell>
	);
}
