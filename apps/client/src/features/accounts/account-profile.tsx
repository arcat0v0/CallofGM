import { type AuthMeResponse, UpdateProfileRequest } from "@cogm/shared";
import { UserRound } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import { useIdentityStore } from "@/stores/identity-store";

export function AccountProfile({
	iconOnly = false,
	label,
}: {
	iconOnly?: boolean;
	label?: string;
}) {
	const account = useIdentityStore((state) => state.account);
	const id = useId();
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const [error, setError] = useState("");
	const [saving, setSaving] = useState(false);

	if (!account) return null;

	async function save() {
		if (saving) return;
		const parsed = UpdateProfileRequest.safeParse({
			displayName: name.trim() || null,
		});
		if (!parsed.success) {
			setError(t("account.displayNameInvalid"));
			return;
		}
		setError("");
		setSaving(true);
		try {
			const result = await api<AuthMeResponse>("/auth/profile", {
				method: "PUT",
				body: JSON.stringify(parsed.data),
			});
			if (useIdentityStore.getState().account?.userId === result.userId) {
				useIdentityStore.getState().setAccount(result);
			}
			setOpen(false);
		} catch {
			setError(t("account.displayNameSaveFailed"));
		} finally {
			setSaving(false);
		}
	}

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (saving) return;
				if (next) {
					setName(account.displayName ?? "");
					setError("");
				}
				setOpen(next);
			}}
		>
			<DialogTrigger asChild>
				<Button
					type="button"
					variant="ghost"
					size={iconOnly ? "icon-sm" : "sm"}
					className="min-h-10 min-w-0 text-md-on-surface-variant"
					title={t("account.profile")}
					aria-label={t("account.profile")}
				>
					<UserRound className="shrink-0" />
					{label ??
						(iconOnly ? null : (
							<span className="hidden truncate sm:block">
								{account.displayName ?? account.username}
							</span>
						))}
				</Button>
			</DialogTrigger>
			<DialogContent className="max-w-sm">
				<DialogHeader>
					<DialogTitle>{t("account.profile")}</DialogTitle>
					<DialogDescription>
						{t("account.loginUsername", { username: account.username })}
					</DialogDescription>
				</DialogHeader>
				<form
					className="grid gap-3"
					onSubmit={(event) => {
						event.preventDefault();
						void save();
					}}
				>
					<Label htmlFor={id}>{t("account.displayName")}</Label>
					<Input
						id={id}
						value={name}
						placeholder={account.username}
						maxLength={40}
						disabled={saving}
						onChange={(event) => setName(event.target.value)}
						aria-describedby={`${id}-hint`}
						aria-invalid={Boolean(error)}
					/>
					<p
						id={`${id}-hint`}
						className="text-body-small text-md-on-surface-variant"
					>
						{t("account.displayNameHint")}
					</p>
					{error ? (
						<p className="text-body-small text-danger" role="alert">
							{error}
						</p>
					) : null}
					<Button type="submit" disabled={saving}>
						{t("common.save")}
					</Button>
				</form>
			</DialogContent>
		</Dialog>
	);
}
