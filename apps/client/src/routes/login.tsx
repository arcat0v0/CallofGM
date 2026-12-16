import { LoginSearch, safeReturnTo } from "@cogm/shared";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
	ArrowLeft,
	Eye,
	EyeOff,
	Lock,
	type LucideIcon,
	User,
} from "lucide-react";
import type * as React from "react";
import { useState } from "react";
import { LoginNightlight } from "@/components/brand/login-nightlight";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupInput,
} from "@/components/ui/input-group";
import { VersionBadge } from "@/features/version/version-badge";
import { t, useI18nVersion } from "@/i18n";
import { isApiError } from "@/lib/api";
import { loginAccount, roleHome } from "@/lib/identity";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/login")({
	validateSearch: (search) => LoginSearch.parse(search),
	component: LoginPage,
});

function LoginField({
	id,
	label,
	icon: Icon,
	children,
}: {
	id: string;
	label: string;
	icon: LucideIcon;
	children: React.ReactNode;
}) {
	return (
		<div className="relative grid gap-2">
			<label
				htmlFor={id}
				className="cursor-text px-1 text-label-large-emph after:absolute after:inset-0"
			>
				{label}
			</label>
			<InputGroup className="h-14 gap-3 rounded-lg border-md-outline/40 bg-md-surface-container-highest px-4 hover:border-md-outline hover:bg-default-hover has-aria-invalid:border-danger contrast-more:border-md-outline forced-colors:focus-within:outline-2 forced-colors:focus-within:outline-offset-2 @max-xs:gap-1 @max-xs:px-2">
				<InputGroupAddon className="pointer-events-none text-foreground @max-xs:hidden [&_svg]:size-6">
					<Icon aria-hidden strokeWidth={1.75} />
				</InputGroupAddon>
				{children}
			</InputGroup>
		</div>
	);
}

function LoginPage() {
	useI18nVersion();
	const search = Route.useSearch();
	const returnTo = safeReturnTo(search.returnTo);
	const [username, setUsername] = useState("");
	const [password, setPassword] = useState("");
	const [showPassword, setShowPassword] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [focus, setFocus] = useState<"username" | "password" | null>(null);
	const [gaze, setGaze] = useState(0);
	const navigate = useNavigate();

	function trackCaret(input: HTMLInputElement) {
		// 只把光标相对位置交给夜灯。短用户名留出继续输入的空间。
		setGaze((input.selectionStart ?? 0) / Math.max(16, input.value.length));
	}

	async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!username.trim() || !password || pending) {
			return;
		}
		setPending(true);
		setError(null);
		try {
			const result = await loginAccount(username.trim(), password);
			if (returnTo) {
				await navigate({ href: returnTo });
				return;
			}
			await navigate({ to: roleHome(result.role) });
		} catch (cause) {
			setError(
				isApiError(cause) && cause.status === 401
					? t("login.invalidCredentials")
					: isApiError(cause)
						? cause.message
						: t("login.failed"),
			);
		} finally {
			setPending(false);
		}
	}

	return (
		<main
			data-motion="expressive"
			className="login-page @container grid min-h-dvh grid-cols-1 place-items-center bg-background text-foreground"
		>
			<header className="flex w-full flex-wrap items-center justify-between gap-2 self-start px-4 @max-xs:justify-center @max-xs:px-1 @3xl:px-8 @7xl:px-10">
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
					className="min-h-11 bg-md-surface-container-high text-md-tertiary"
				>
					<Link to="/">
						<ArrowLeft aria-hidden />
						{t("login.back")}
					</Link>
				</Button>
			</header>

			<div className="login-body w-full max-w-131 px-3 @max-xs:px-1">
				<LoginNightlight
					focus={focus}
					showPassword={showPassword}
					pending={pending}
					error={error !== null}
					gaze={gaze}
				/>
				<form
					method="post"
					aria-labelledby="login-title"
					onSubmit={handleSubmit}
					onBlur={() => setFocus(null)}
					className="rounded-(--radius-xl-inc) bg-surface px-5 @max-xs:px-2 @lg:rounded-2xl @lg:px-10"
				>
					<h1
						id="login-title"
						className="text-center text-display-small-emph @lg:text-display-medium-emph"
					>
						{t("login.title")}
					</h1>
					<p className="mt-1 text-center text-foreground-muted text-body-large">
						{t("login.subtitle")}
					</p>

					<div className="mt-5 grid gap-4 @lg:mt-6 @lg:gap-5">
						<LoginField
							id="login-username"
							label={t("login.usernameLabel")}
							icon={User}
						>
							<InputGroupInput
								id="login-username"
								type="text"
								name="username"
								placeholder={t("login.usernamePlaceholder")}
								aria-invalid={error !== null}
								aria-describedby={error ? "login-error" : undefined}
								autoComplete="username"
								autoCapitalize="none"
								spellCheck={false}
								enterKeyHint="next"
								readOnly={pending}
								value={username}
								onFocus={(event) => {
									setFocus("username");
									trackCaret(event.currentTarget);
								}}
								onSelect={(event) => trackCaret(event.currentTarget)}
								onChange={(event) => {
									setUsername(event.currentTarget.value);
									trackCaret(event.currentTarget);
									setError(null);
								}}
								className="relative h-full scroll-mb-56 text-body-large placeholder:text-foreground-muted"
							/>
						</LoginField>

						<LoginField
							id="login-password"
							label={t("login.passwordLabel")}
							icon={Lock}
						>
							<InputGroupInput
								id="login-password"
								type={showPassword ? "text" : "password"}
								name="password"
								placeholder={t("login.passwordPlaceholder")}
								aria-invalid={error !== null}
								aria-describedby={error ? "login-error" : undefined}
								autoComplete="current-password"
								autoCapitalize="none"
								spellCheck={false}
								enterKeyHint="go"
								readOnly={pending}
								value={password}
								onFocus={() => setFocus("password")}
								onChange={(event) => {
									setPassword(event.currentTarget.value);
									setError(null);
								}}
								className={cn(
									"relative h-full scroll-mb-28 placeholder:text-foreground-muted",
									!showPassword && password
										? "text-title-large tracking-widest"
										: "text-body-large",
								)}
							/>
							<InputGroupButton
								type="button"
								onFocus={() => setFocus("password")}
								onClick={() => setShowPassword((value) => !value)}
								aria-controls="login-password"
								aria-label={
									showPassword
										? t("login.hidePassword")
										: t("login.showPassword")
								}
								className="relative size-11 text-foreground [&_svg]:size-6"
							>
								{showPassword ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
							</InputGroupButton>
						</LoginField>
					</div>
					<p
						id="login-error"
						role="alert"
						aria-atomic="true"
						className="grid min-h-7 items-center px-1 text-body-medium text-danger wrap-anywhere"
					>
						{error}
					</p>
					<Button
						type="submit"
						disabled={pending || !username.trim() || !password}
						aria-live="polite"
						className="min-h-14 w-full text-title-medium-emph"
					>
						{pending ? t("login.pending") : t("login.submit")}
					</Button>
					<p className="mt-4 text-center text-balance whitespace-pre-line text-foreground-muted text-body-medium @lg:mt-5">
						{t("login.hint")}
					</p>
				</form>
			</div>

			<footer className="self-end">
				<VersionBadge className="min-h-11 cursor-pointer font-sans text-foreground-muted text-body-medium tabular-nums underline decoration-dotted underline-offset-4 hover:decoration-solid focus-visible:decoration-solid" />
			</footer>
		</main>
	);
}
