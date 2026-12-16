import type { SessionDto, SessionStatus } from "@cogm/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Dice5, Plus, Search, SquarePower, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { EmptyState, ListSkeleton } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@/components/ui/input-group";
import {
	AdminLibraryHeader,
	AdminWorkbench,
} from "@/features/gm-admin/admin-workbench";
import {
	loadCharacterPreview,
	loadDashboard,
	searchSessions,
	useDashboardData,
} from "@/features/gm-admin/dashboard-data";
import { DashboardLibrary } from "@/features/gm-admin/dashboard-library";
import { DashboardMetrics } from "@/features/gm-admin/dashboard-metrics";
import {
	FeaturedSession,
	OtherSessions,
} from "@/features/gm-admin/dashboard-sessions";
import { CreateSessionDialog } from "@/features/gm-admin/dialogs/create-session-dialog";
import { ImportCharacterSheetDialog } from "@/features/gm-admin/dialogs/import-character-sheet-dialog";
import { t, useI18nVersion } from "@/i18n";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { requireGmAuth } from "@/lib/identity";

export const Route = createFileRoute("/gm/")({
	beforeLoad: requireGmAuth,
	component: GmDashboardPage,
});

function GmDashboardPage() {
	useI18nVersion();
	const [createOpen, setCreateOpen] = useState(false);
	const [importOpen, setImportOpen] = useState(false);
	const [endTarget, setEndTarget] = useState<SessionDto | null>(null);
	const [renameTarget, setRenameTarget] = useState<SessionDto | null>(null);
	const [renameName, setRenameName] = useState("");
	const [query, setQuery] = useState("");
	const searchRef = useRef<HTMLInputElement>(null);
	const { data, error, reload } = useDashboardData(loadDashboard);
	const characters = useDashboardData(loadCharacterPreview);
	const [featured, ...others] = searchSessions(data?.sessions ?? [], query);

	function clearSearch() {
		setQuery("");
		searchRef.current?.focus();
	}

	async function renameSession(sessionId: string) {
		try {
			await api(`/gm/sessions/${encodeURIComponent(sessionId)}/name`, {
				method: "POST",
				body: JSON.stringify({ name: renameName.trim() || null }),
			});
			setRenameTarget(null);
			toast.success(t("gm.dashboard.renamed"));
			reload();
		} catch (error) {
			toast.error(errorText(error, "gm.dashboard.renameFailed"));
		}
	}

	async function patchStatus(sessionId: string, status: SessionStatus) {
		try {
			await api(`/gm/sessions/${encodeURIComponent(sessionId)}/status`, {
				method: "POST",
				body: JSON.stringify({ status }),
			});
			reload();
		} catch (error) {
			toast.error(errorText(error, "gm.dashboard.statusUpdateFailed"));
		}
	}

	const actions = {
		rename(session: SessionDto) {
			setRenameTarget(session);
			setRenameName(session.name ?? "");
		},
		end: setEndTarget,
		advance: patchStatus,
	};

	function importButton(className: string) {
		return (
			<Button
				variant="tertiarySoft"
				size="sm"
				className={`gm-import-action ${className}`}
				onClick={() => setImportOpen(true)}
			>
				<Upload aria-hidden />
				{t("gm.dashboard.importExcel")}
			</Button>
		);
	}

	return (
		<AdminWorkbench>
			<div className="@container/dashboard flex min-w-0 flex-col gap-4 max-md:gap-3">
				<AdminLibraryHeader
					title={t("gm.dashboard.title")}
					search={
						<InputGroup>
							<InputGroupAddon>
								<Search aria-hidden />
							</InputGroupAddon>
							<InputGroupInput
								ref={searchRef}
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								onKeyDown={(event) => {
									if (event.key === "Escape") clearSearch();
								}}
								aria-label={t("gm.dashboard.search")}
								placeholder={t("gm.dashboard.search")}
							/>
							{query ? (
								<InputGroupButton
									className="size-11"
									aria-label={t("gm.library.clearSearch")}
									onClick={clearSearch}
								>
									<X aria-hidden />
								</InputGroupButton>
							) : null}
						</InputGroup>
					}
					actions={
						<>
							{importButton("hidden md:inline-flex")}
							<Button
								size="sm"
								className="min-h-11"
								onClick={() => setCreateOpen(true)}
							>
								<Plus aria-hidden />
								{t("gm.dashboard.createSession")}
							</Button>
						</>
					}
				/>
				{error ? (
					<div
						role="alert"
						className="flex items-center gap-2 text-body-medium"
					>
						{errorText(error, "gm.dashboard.loadFailed")}
						<Button
							size="sm"
							variant="tertiary"
							className="min-h-11"
							onClick={reload}
						>
							{t("common.retry")}
						</Button>
					</div>
				) : null}
				{data ? (
					<>
						<div className="gm-dashboard-lead grid min-w-0 gap-3 @lg/dashboard:gap-4">
							{featured ? (
								<FeaturedSession item={featured} actions={actions} />
							) : data.sessions.length ? (
								<EmptyState
									icon={Search}
									title={t("gm.dashboard.noResults")}
									action={
										<Button
											size="sm"
											variant="tertiary"
											className="min-h-11"
											onClick={clearSearch}
										>
											{t("gm.library.clearSearch")}
										</Button>
									}
								/>
							) : (
								<EmptyState
									icon={Dice5}
									title={t("gm.dashboard.noSessions")}
									description={
										data.modules.length
											? undefined
											: t("gm.dashboard.needModule")
									}
									action={
										data.modules.length ? (
											<Button
												size="sm"
												className="min-h-11"
												onClick={() => setCreateOpen(true)}
											>
												<Plus /> {t("gm.dashboard.createSession")}
											</Button>
										) : (
											<Button size="sm" className="min-h-11" asChild>
												<Link to="/gm/modules">
													{t("gm.modules.scopeRoot")}
												</Link>
											</Button>
										)
									}
								/>
							)}
							{importButton("w-full md:hidden")}
							<DashboardMetrics
								sessions={data.sessions.length}
								active={
									data.sessions.filter(
										({ session }) => session.status === "active",
									).length
								}
								modules={data.modules.length}
								characters={characters.data?.total}
							/>
						</div>
						<OtherSessions items={others} actions={actions} />
						<DashboardLibrary
							modules={data.modules}
							characters={characters.data?.items}
							error={characters.error}
							retry={characters.reload}
						/>
					</>
				) : (
					<>
						{error ? null : <ListSkeleton />}
						{importButton("w-full md:hidden")}
					</>
				)}
			</div>
			<CreateSessionDialog
				open={createOpen}
				onOpenChange={setCreateOpen}
				onCreated={() => {
					setQuery("");
					reload();
				}}
			/>
			<ImportCharacterSheetDialog
				open={importOpen}
				onOpenChange={setImportOpen}
				onImported={characters.reload}
			/>
			<Dialog
				open={renameTarget !== null}
				onOpenChange={(open) => {
					if (!open) setRenameTarget(null);
				}}
			>
				<DialogContent className="max-w-md">
					<DialogHeader>
						<DialogTitle>{t("gm.dashboard.renameTitle")}</DialogTitle>
						<DialogDescription>
							{t("gm.dashboard.renameDescription", {
								id: renameTarget?.id.slice(0, 8) ?? "",
							})}
						</DialogDescription>
					</DialogHeader>
					<Input
						value={renameName}
						onChange={(event) => setRenameName(event.target.value)}
						placeholder={t("gm.dashboard.renamePlaceholder")}
						maxLength={60}
						aria-label={t("gm.dashboard.sessionName")}
						autoFocus
					/>
					<DialogFooter>
						<Button
							variant="tertiary"
							size="sm"
							onClick={() => setRenameTarget(null)}
						>
							{t("common.cancel")}
						</Button>
						<Button
							variant="primary"
							size="sm"
							onClick={() => {
								const id = renameTarget?.id;
								if (id) void renameSession(id);
							}}
						>
							{t("common.save")}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
			<ConfirmDialog
				open={endTarget !== null}
				onOpenChange={(open) => {
					if (!open) setEndTarget(null);
				}}
				icon={SquarePower}
				confirmIcon={SquarePower}
				title={t("gm.dashboard.endTitle")}
				description={t("gm.dashboard.endDescription", {
					id: endTarget?.id.slice(0, 8) ?? "",
				})}
				confirmLabel={t("gm.dashboard.endConfirm")}
				onConfirm={() => {
					const id = endTarget?.id;
					setEndTarget(null);
					if (id) {
						void patchStatus(id, "ended");
					}
				}}
			/>
		</AdminWorkbench>
	);
}
