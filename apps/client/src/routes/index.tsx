import {
	extractSessionReference,
	isSixHexSessionReference,
	ResolveSessionReferenceResponse,
} from "@cogm/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Key, Link as LinkIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { HomeCircle } from "@/components/brand/home-circle";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupInput,
} from "@/components/ui/input-group";
import { VersionBadge } from "@/features/version/version-badge";
import { t, useI18nVersion } from "@/i18n";
import { api, isApiError } from "@/lib/api";

export const Route = createFileRoute("/")({
	component: HomePage,
});

type EntryState =
	| { status: "idle" | "resolving" | "leaving" }
	| { status: "error"; message: string };

function circleAnimations(page: HTMLElement | null, name: string) {
	const circle = page?.querySelector(".home-circle");
	return (
		circle
			?.getAnimations?.({ subtree: true })
			.filter(
				(item) => "animationName" in item && item.animationName === name,
			) ?? []
	);
}

export function HomePage() {
	useI18nVersion();
	const [code, setCode] = useState("");
	const [entry, setEntry] = useState<EntryState>({ status: "idle" });
	const pageRef = useRef<HTMLElement>(null);
	const inputRef = useRef<HTMLInputElement>(null);
	const pending = useRef<AbortController | null>(null);
	const navigate = useNavigate();
	const busy = entry.status === "resolving" || entry.status === "leaving";
	const error = entry.status === "error" ? entry.message : null;

	useEffect(() => () => pending.current?.abort(), []);

	useEffect(() => {
		if (entry.status === "error") inputRef.current?.focus();
	}, [entry]);

	function handleInput(event: React.FormEvent<HTMLInputElement>) {
		if (pending.current) return;
		setCode(event.currentTarget.value);
		if (error) setEntry({ status: "idle" });
	}

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (pending.current) return;

		const reference = extractSessionReference(code);
		if (!reference) {
			// 再次提交同一个错误时，状态不变，需重放已有的提示动画。
			for (const animation of circleAnimations(
				pageRef.current,
				"home-circle-error",
			)) {
				animation.currentTime = 0;
				animation.play();
			}
			setEntry({
				status: "error",
				message: code.trim() ? t("home.invalidLink") : t("home.required"),
			});
			return;
		}

		const request = new AbortController();
		pending.current = request;
		try {
			let sessionId = reference;
			if (isSixHexSessionReference(reference)) {
				setEntry({ status: "resolving" });
				const resolved = ResolveSessionReferenceResponse.parse(
					await api<ResolveSessionReferenceResponse>(
						`/public/session-references/${encodeURIComponent(reference)}`,
						{ signal: request.signal },
					),
				);
				if (request.signal.aborted) return;
				sessionId = resolved.sessionId;
			}

			// 先让离场样式生效，只等待散开动画。减少动态效果时直接进入。
			flushSync(() => setEntry({ status: "leaving" }));
			const exits = circleAnimations(pageRef.current, "home-circle-exit");
			if (exits.length) {
				await Promise.allSettled(exits.map((animation) => animation.finished));
			}
			if (request.signal.aborted) return;
			await navigate({ to: "/join/$sessionId", params: { sessionId } });
			// 进团页尚未挂载就后退时，路由可能复用当前首页。
			if (!request.signal.aborted) setEntry({ status: "idle" });
		} catch (cause) {
			if (!request.signal.aborted) {
				setEntry({
					status: "error",
					message: isApiError(cause) ? cause.message : t("error.fallback"),
				});
			}
		} finally {
			pending.current = null;
		}
	}

	return (
		<main
			ref={pageRef}
			data-state={entry.status}
			data-motion="expressive"
			className="home-page @container relative isolate grid min-h-[max(100dvh,26rem)] w-full grid-cols-1 grid-rows-[1fr_auto_1fr] place-items-center overflow-x-clip bg-background text-foreground"
		>
			<HomeCircle />
			<header className="relative flex w-full flex-wrap items-center justify-between gap-2 self-start px-4 pt-4 @max-xs:justify-center @max-xs:px-1 @max-xs:pb-4 @3xl:px-8 @3xl:pt-5 @7xl:px-10 @7xl:pt-6">
				<div className="flex items-center gap-2">
					<Logo alt="" className="size-10 shrink-0 @3xl:size-12" />
					<div className="flex flex-col @5xl:flex-row @5xl:items-center @5xl:gap-3">
						<span className="font-serif text-title-large-emph @3xl:text-headline-medium-emph">
							{t("app.name")}
						</span>
						<span className="text-foreground-muted text-body-small @3xl:text-body-medium">
							{t("app.subtitle")}
						</span>
					</div>
				</div>
				<Button
					asChild
					variant="tertiary"
					size="sm"
					className="min-h-11 bg-md-surface-container-high text-accent"
				>
					<Link to="/login">
						<Key aria-hidden className="-rotate-45 -scale-x-100" />
						{t("home.accountEntry")}
					</Link>
				</Button>
			</header>
			<form
				onSubmit={handleSubmit}
				aria-labelledby="home-title"
				className="relative w-[86%] max-w-84 text-center @max-xs:w-[94%] @3xl:w-[56%] @3xl:max-w-lg"
			>
				<h1
					id="home-title"
					className="text-balance text-display-small-emph @3xl:text-display-medium-emph @5xl:text-display-large-emph"
				>
					{t("home.title")}
				</h1>
				<p
					id="home-intro"
					className="mt-2 text-balance text-foreground-muted text-body-medium @3xl:text-body-large"
				>
					{t("home.intro")}
				</p>
				<div className="mt-5 flex flex-col gap-3 @3xl:mt-6 @3xl:flex-row">
					<InputGroup className="relative h-14 gap-2.5 rounded-(--radius-lg-inc) border-transparent px-4 @max-xs:px-3 hover:border-md-outline hover:bg-field focus-within:ring-focus-ring/30 @3xl:flex-1">
						<label
							htmlFor="home-code"
							className="cursor-text before:absolute before:inset-0"
						>
							<span className="sr-only">{t("home.codeLabel")}</span>
							<InputGroupAddon className="relative text-foreground-muted @max-xs:hidden [&_svg]:size-5">
								<LinkIcon aria-hidden />
							</InputGroupAddon>
						</label>
						<InputGroupInput
							id="home-code"
							ref={inputRef}
							value={code}
							disabled={busy}
							autoComplete="off"
							autoCapitalize="none"
							spellCheck={false}
							enterKeyHint="go"
							onChange={handleInput}
							onInput={handleInput}
							aria-invalid={!!error}
							aria-describedby={error ? "home-error" : "home-intro"}
							placeholder={t("home.codePlaceholder")}
							className="relative h-full text-body-large placeholder:text-foreground-muted"
						/>
					</InputGroup>
					<Button
						type="submit"
						disabled={busy}
						aria-live="polite"
						className="min-h-14 text-title-medium-emph @3xl:w-30 @3xl:px-2.5 [&_svg]:size-5"
					>
						{entry.status === "resolving" ? (
							t("home.resolving")
						) : (
							<>
								{t("home.enter")}
								<ArrowRight aria-hidden />
							</>
						)}
					</Button>
				</div>
				<p
					id="home-error"
					role="alert"
					aria-atomic="true"
					className="min-h-8 px-2 pt-2 text-balance text-body-medium text-danger @max-[22.5rem]:min-h-13"
				>
					{error}
				</p>
			</form>
			<footer className="relative mb-4 flex flex-wrap items-center justify-center self-end text-foreground-muted @3xl:mb-3">
				<VersionBadge className="min-h-11 font-sans text-foreground-muted text-body-medium tabular-nums" />
				<Link
					to="/credits"
					className="inline-flex min-h-11 items-center rounded-full px-4 text-body-medium underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none"
				>
					{t("credits.link")}
				</Link>
			</footer>
		</main>
	);
}
