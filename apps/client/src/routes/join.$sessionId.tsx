import type { JoinInfoResponse, SessionStatus } from "@cogm/shared";
import type { JoinSeatView } from "@cogm/theme-sdk";
import { useIdentityStore } from "@/stores/identity-store";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Link2Off, LogIn, LogOut, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { VersionBadge } from "@/features/version/version-badge";
import { t, useI18nVersion } from "@/i18n";
import { api, isApiError } from "@/lib/api";
import { initialsOf } from "@/lib/format";
import { ensurePlayer, fetchAccountMe, logoutAccount } from "@/lib/identity";
import { enterWithPlayerCharacter } from "@/lib/session-entry";
import { cn } from "@/lib/utils";
import { ThemeScope } from "@/themes/runtime/theme-scope";
import { ThemeSlot } from "@/themes/runtime/theme-slot";

export const Route = createFileRoute("/join/$sessionId")({
	component: JoinPage,
});

const OB_SEAT_ID = "ob";

const STAGGER_DELAYS = ["delay-75", "delay-150", "delay-225"] as const;

const joinInfoRequests = new Map<string, Promise<JoinInfoResponse>>();

function viewerCacheKey(
	account: Awaited<ReturnType<typeof fetchAccountMe>>,
	playerId: string | null,
): string {
	if (!account) {
		return `anonymous:${playerId ?? ""}`;
	}
	if (account.role === "pl") {
		return `pl:${account.userId}`;
	}
	return `account:${account.role}:${account.userId}`;
}

function fetchJoinInfo(
	sessionId: string,
	viewerKey: string,
): Promise<JoinInfoResponse> {
	const cacheKey = `${encodeURIComponent(sessionId)}:${viewerKey}`;
	const pending = joinInfoRequests.get(cacheKey);
	if (pending) {
		return pending;
	}
	const request = api<JoinInfoResponse>(
		`/public/sessions/${encodeURIComponent(sessionId)}/join-info`,
	);
	joinInfoRequests.set(cacheKey, request);
	const clear = () => {
		if (joinInfoRequests.get(cacheKey) === request) {
			joinInfoRequests.delete(cacheKey);
		}
	};
	void request.then(clear, clear);
	return request;
}

function JoinPage() {
	useI18nVersion();
	const { sessionId } = Route.useParams();
	const navigate = useNavigate();
	const [pcSeats, setPcSeats] = useState<
		Array<{ id: string; name: string; claimed: boolean }>
	>([]);
	const [status, setStatus] = useState<SessionStatus | null>(null);
	const [moduleName, setModuleName] = useState<string | null>(null);
	const [sessionName, setSessionName] = useState<string | null>(null);
	const [themeId, setThemeId] = useState<string | null>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [loading, setLoading] = useState(true);
	const [joining, setJoining] = useState(false);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [loadErrorCode, setLoadErrorCode] = useState<string | null>(null);
	const [accountRole, setAccountRole] = useState<string | null>(null);
	const [leavingGm, setLeavingGm] = useState(false);
	const [reloadToken, setReloadToken] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: retry and account switching rerun the join request
	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		setLoadError(null);
		setLoadErrorCode(null);
		void (async () => {
			try {
				const account = await fetchAccountMe();
				if (!cancelled) {
					setAccountRole(account?.role ?? null);
				}
				const playerId = account ? null : useIdentityStore.getState().playerId;
				if (cancelled) {
					return;
				}
				const info = await fetchJoinInfo(
					sessionId,
					viewerCacheKey(account, playerId),
				);
				if (cancelled) {
					return;
				}
				if (account?.role === "pl" && info.session.status !== "ended") {
					const entry = await enterWithPlayerCharacter(
						sessionId,
						account.userId,
					);
					if (cancelled) return;
					if (entry.sessionStatus !== "ended" && entry.claim?.role === "pc") {
						await navigate({
							to: "/play/$sessionId",
							params: { sessionId },
							replace: true,
						});
						return;
					}
				}
				const nextPcSeats = info.characters
					.filter((character) => character.kind === "pc" && character.claimable)
					.map((character) => ({
						id: character.id,
						name: character.name,
						claimed: character.claimed,
					}));
				setPcSeats(nextPcSeats);
				setStatus(info.session.status);
				setModuleName(info.session.moduleName);
				setSessionName(info.session.name);
				setThemeId(info.session.themeId);
				if (info.session.status === "ended" || account?.role !== "pl") {
					setSelectedId(OB_SEAT_ID);
				} else {
					const firstOpen = nextPcSeats.find((seat) => !seat.claimed);
					setSelectedId(firstOpen?.id ?? OB_SEAT_ID);
				}
			} catch (error) {
				if (!cancelled) {
					setLoadError(
						isApiError(error) ? error.message : t("join.loadFailed"),
					);
					setLoadErrorCode(isApiError(error) ? error.code : null);
				}
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [navigate, sessionId, reloadToken]);

	const isEnded = status === "ended";
	const loginRequired = !isEnded && accountRole === null;

	const cardSeats: JoinSeatView[] = pcSeats.map((seat) => ({
		id: seat.id,
		name: seat.name,
		detail: t("join.pcDetail"),
		initial: initialsOf(seat.name),
		kind: "character",
		claimed: seat.claimed,
	}));
	const obSeat: JoinSeatView = {
		id: OB_SEAT_ID,
		name: t("join.obName"),
		detail: t("join.obDetail"),
		kind: "spectator",
		claimed: false,
	};
	const seats = [...cardSeats, obSeat];
	const selectedSeat = seats.find(
		(seat) => seat.id === selectedId && !seat.claimed,
	);

	const handleJoin = async (spectate = false) => {
		if (joining) {
			return;
		}
		if (
			!spectate &&
			!isEnded &&
			selectedSeat?.kind === "character" &&
			accountRole !== "pl"
		) {
			setLoadError(t("join.loginRequired"));
			setLoadErrorCode("PLAYER_LOGIN_REQUIRED");
			return;
		}
		setJoining(true);
		try {
			const account = await fetchAccountMe();
			if (!account) {
				await ensurePlayer();
			}
			const claimPayload =
				spectate || isEnded || selectedSeat?.kind === "spectator"
					? { role: "ob" as const }
					: { role: "pc" as const, characterId: selectedSeat?.id };
			await api(`/sessions/${encodeURIComponent(sessionId)}/claim`, {
				method: "POST",
				body: JSON.stringify(claimPayload),
			});
			await navigate({ to: "/play/$sessionId", params: { sessionId } });
		} catch (error) {
			const code = isApiError(error) ? error.code : null;
			setLoadError(
				code === "PLAYER_LOGIN_REQUIRED"
					? t("join.loginRequired")
					: isApiError(error)
						? error.message
						: t("join.claimFailed"),
			);
			setLoadErrorCode(code);
		} finally {
			setJoining(false);
		}
	};

	async function leaveGmAndRetry() {
		if (leavingGm) {
			return;
		}
		setLeavingGm(true);
		try {
			const account = await fetchAccountMe();
			if (account) {
				await logoutAccount().catch(() => undefined);
				setAccountRole(null);
			}
			setLoadError(null);
			setLoadErrorCode(null);
			setReloadToken((token) => token + 1);
		} finally {
			setLeavingGm(false);
		}
	}

	const header = (
		<ThemeSlot
			name="join.header"
			ctx={{
				status,
				moduleName,
				sessionName,
				loading,
				ended: isEnded,
				loadError,
			}}
		/>
	);

	const notice =
		!loading && loginRequired && !loadError ? (
			<div className="bg-md-tertiary-container/30 flex max-w-md flex-col items-center gap-2 rounded-2xl px-6 py-5 text-center">
				<span className="text-body-medium text-md-on-tertiary-container">
					{t("join.guestOptions")}
				</span>
			</div>
		) : loadError ? (
			<div className="animate-in fade-in slide-in-from-bottom-4 ease-expressive-default-spatial flex flex-col items-center gap-4 duration-500">
				<div className="bg-md-error-container text-md-on-error-container flex size-16 items-center justify-center rounded-t-full rounded-b-xl">
					<Link2Off className="size-7" />
				</div>
				<p className="text-danger text-body-medium text-center">{loadError}</p>
			</div>
		) : isEnded ? (
			<div className="bg-md-tertiary-container/30 animate-in fade-in slide-in-from-bottom-4 ease-expressive-default-spatial flex max-w-md flex-col items-center gap-2 rounded-2xl px-6 py-5 text-center duration-500">
				<span className="text-body-medium text-md-on-tertiary-container">
					{t("join.seatsClosed")}
				</span>
				<span className="text-body-small text-md-on-surface-variant">
					{t("join.seatsClosedDescription")}
				</span>
			</div>
		) : !loading &&
			accountRole === "pl" &&
			!cardSeats.some((seat) => !seat.claimed) ? (
			<p className="max-w-md text-center text-body-medium text-foreground-secondary">
				{t("join.noAvailablePc")}
			</p>
		) : null;

	const seatNodes = loading ? (
		<p className="text-foreground-tertiary text-body-medium">
			{t("join.loadingSeats")}
		</p>
	) : (
		<div
			className="flex flex-wrap justify-center gap-4"
			role="radiogroup"
			aria-label={t("join.chooseGroup")}
		>
			{cardSeats.map((seat, index) => (
				<ThemeSlot
					key={seat.id}
					name="join.seat-card"
					ctx={{
						seat,
						selected: selectedId === seat.id,
						disabled: seat.claimed,
						onSelect: () => setSelectedId(seat.id),
						variant: "card",
						className: cn(
							"animate-in fade-in slide-in-from-bottom-4 duration-500 ease-expressive-default-spatial fill-mode-backwards",
							STAGGER_DELAYS[index % STAGGER_DELAYS.length],
						),
					}}
				/>
			))}
		</div>
	);

	const spectator =
		!loading && !loadError && !loginRequired && !isEnded ? (
			<div className="animate-in fade-in slide-in-from-bottom-4 duration-500 ease-expressive-default-spatial fill-mode-backwards delay-225 flex w-full justify-center">
				<ThemeSlot
					name="join.seat-card"
					ctx={{
						seat: obSeat,
						selected: selectedId === obSeat.id,
						disabled: false,
						onSelect: () => setSelectedId(obSeat.id),
						variant: "row",
					}}
				/>
			</div>
		) : null;

	const action = loading ? null : loginRequired && !loadError ? (
		<div className="animate-in fade-in slide-in-from-bottom-4 ease-expressive-default-spatial flex flex-wrap items-center justify-center gap-2 duration-500">
			<Button asChild variant="primary" size="lg">
				<Link to="/login" search={{ returnTo: `/join/${sessionId}` }}>
					<LogIn className="size-4" />
					{t("join.loginToClaim")}
				</Link>
			</Button>
			<Button
				type="button"
				variant="tertiarySoft"
				size="lg"
				disabled={joining}
				onClick={() => void handleJoin(true)}
			>
				{t("join.enterAs", { name: obSeat.name })}
			</Button>
		</div>
	) : loadError ? (
		<div className="animate-in fade-in slide-in-from-bottom-4 ease-expressive-default-spatial flex flex-wrap items-center justify-center gap-2 duration-500">
			{loadErrorCode === "GM_SESSION_ACTIVE" ? (
				<Button
					type="button"
					variant="primary"
					size="lg"
					disabled={leavingGm}
					onClick={() => void leaveGmAndRetry()}
				>
					<LogOut className="size-4" />
					{t("join.leaveGmAndJoin")}
				</Button>
			) : (
				<Button
					type="button"
					variant="primary"
					size="lg"
					onClick={() => setReloadToken((token) => token + 1)}
				>
					<RotateCw className="size-4" />
					{t("common.retry")}
				</Button>
			)}
			<Button asChild variant="tonal" size="lg">
				<Link to="/">{t("play.returnEntry")}</Link>
			</Button>
		</div>
	) : (
		<div className="animate-in fade-in slide-in-from-bottom-4 duration-500 ease-expressive-default-spatial fill-mode-backwards delay-225 flex flex-col items-center gap-3">
			<Button
				type="button"
				disabled={joining || (!isEnded && !selectedSeat)}
				onClick={() => void handleJoin()}
				variant="primary"
				size="lg"
			>
				<LogIn className="size-4" />
				{isEnded
					? t("join.enterReview")
					: selectedSeat
						? t("join.enterAs", { name: selectedSeat.name })
						: t("join.selectSeat")}
			</Button>
			<p className="text-label-small text-foreground-tertiary">
				{isEnded ? t("join.reviewHint") : t("join.bgmHint")}
			</p>
		</div>
	);

	return (
		<ThemeScope themeId={themeId}>
			<ThemeSlot
				name="join.layout"
				ctx={{
					nodes: {
						header,
						notice,
						seats: loadError || loginRequired || isEnded ? null : seatNodes,
						spectator,
						action,
					},
					view: {
						sessionId,
						status,
						moduleName,
						sessionName,
						loading,
						joining,
						selectedName: selectedSeat?.name ?? null,
						ended: isEnded,
						loadError,
					},
					actions: { join: () => void handleJoin(loginRequired) },
				}}
			/>
			<VersionBadge className="fixed bottom-3 left-3 z-20" />
		</ThemeScope>
	);
}
