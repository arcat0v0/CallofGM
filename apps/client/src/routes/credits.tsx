import type { ContentAttributionDto } from "@cogm/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fetchContentAttributions } from "@/features/content-library/content-api";
import { t, useI18nVersion } from "@/i18n";
import { errorText } from "@/lib/errors";

export const Route = createFileRoute("/credits")({
	component: CreditsPage,
});

/** 项目自带内容的授权署名（D&D SRD 5.2.1、5.1，CC-BY-4.0） */
const BUILTIN_CREDITS = [
	{
		id: "srd-5.2.1",
		title: "System Reference Document 5.2.1",
		text: "This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.",
		url: "https://www.dndbeyond.com/srd",
		license: "CC-BY-4.0",
	},
	{
		id: "srd-5.1",
		title: "System Reference Document 5.1",
		text: "This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.",
		url: "https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf",
		license: "CC-BY-4.0",
	},
] as const;

function PackCredit({ pack }: { pack: ContentAttributionDto }) {
	return (
		<li>
			<Card variant="secondary" className="gap-1.5 px-4 py-3">
			<div className="flex flex-wrap items-center gap-2">
				<h3 className="text-foreground font-sans text-title-small-emph">
					{pack.name}
				</h3>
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
			</div>
			<p className="text-foreground-secondary whitespace-pre-line text-body-small">
				{pack.license.attribution}
			</p>
			<p className="text-foreground-tertiary text-label-small">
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
				{pack.source ? (
					<>
						{" · "}
						{pack.source.url && /^https?:\/\//i.test(pack.source.url) ? (
							<a href={pack.source.url} target="_blank" rel="noreferrer"
								className="text-foreground-link underline-offset-2 hover:underline">
								{pack.source.name}
							</a>
						) : pack.source.name}
						{pack.source.revision ? " @ " + pack.source.revision : ""}
					</>
				) : null}
				{pack.license.srdUrl && (
					<>
						{" "}
						·{" "}
						<a
							href={pack.license.srdUrl}
							target="_blank"
							rel="noreferrer"
							className="text-foreground-link underline-offset-2 hover:underline"
						>
							{t("contentPacks.srd")}
						</a>
					</>
				)}
			</p>
			</Card>
		</li>
	);
}

export function CreditsPage() {
	useI18nVersion();
	const [packs, setPacks] = useState<ContentAttributionDto[] | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let cancelled = false;
		void fetchContentAttributions()
			.then((items) => {
				if (!cancelled) setPacks(items);
			})
			.catch((cause) => {
				if (!cancelled) {
					setPacks([]);
					setError(errorText(cause, "credits.loadFailed"));
				}
			});
		return () => {
			cancelled = true;
		};
	}, []);

	return (
		<main className="bg-background mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-8 px-4 py-10 sm:px-6">
			<header className="flex flex-col gap-4">
				<Button
					asChild
					variant="tonal"
					size="sm"
					className="w-fit"
				>
					<Link to="/">
						<ChevronLeft />
						{t("credits.back")}
					</Link>
				</Button>
				<div className="flex items-center gap-3">
					<Logo className="size-10" />
					<div className="flex flex-col">
						<h1 className="text-foreground font-serif text-headline-medium-emph">
							{t("credits.title")}
						</h1>
						<p className="text-foreground-secondary text-body-medium">
							{t("credits.description")}
						</p>
					</div>
				</div>
			</header>

			<section aria-labelledby="credits-builtin" className="flex flex-col gap-3">
				<h2
					id="credits-builtin"
					className="text-foreground font-sans text-title-medium-emph"
				>
					{t("credits.builtin")}
				</h2>
				<ul className="flex flex-col gap-2">
					{BUILTIN_CREDITS.map((credit) => (
						<li key={credit.id}>
							<Card variant="secondary" className="gap-1.5 px-4 py-3">
								<h3 className="text-foreground font-sans text-title-small-emph">
									{credit.title}
								</h3>
								<p className="text-foreground-secondary text-body-small">
									{credit.text}
								</p>
								<p className="text-md-tertiary text-label-small">
									{credit.license}
								</p>
							</Card>
						</li>
					))}
				</ul>
			</section>

			<section aria-labelledby="credits-packs" className="flex flex-col gap-3">
				<h2
					id="credits-packs"
					className="text-foreground font-sans text-title-medium-emph"
				>
					{t("credits.packs")}
				</h2>
				{error ? (
					<p role="alert" className="text-danger text-body-medium">
						{error}
					</p>
				) : null}
				{packs === null ? (
					<p className="text-foreground-secondary text-body-medium">
						{t("common.loading")}
					</p>
				) : packs.length === 0 && !error ? (
					<p className="text-foreground-secondary text-body-medium">
						{t("credits.noPacks")}
					</p>
				) : (
					<ul className="flex flex-col gap-2">
						{packs.map((pack) => (
							<PackCredit key={pack.packId} pack={pack} />
						))}
					</ul>
				)}
			</section>
		</main>
	);
}
