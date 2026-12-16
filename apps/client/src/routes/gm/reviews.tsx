import { CharacterReviewDto } from "@cogm/shared";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, ClipboardCheck, Link2, ScrollText, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmptyState, ListSkeleton } from "@/components/shared/empty-state";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	AdminWorkbench,
	AdminWorkbenchHeader,
} from "@/features/gm-admin/admin-workbench";
import { t, useI18nVersion } from "@/i18n";
import { api, isApiError } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { formatStamp, initialsOf } from "@/lib/format";
import { requireGmAuth } from "@/lib/identity";
import { getRuleComponent } from "@/rules/registry";

export const Route = createFileRoute("/gm/reviews")({
	beforeLoad: () => requireGmAuth(),
	component: ReviewsPage,
});

function ReviewsPage() {
	useI18nVersion();
	const [reviews, setReviews] = useState<CharacterReviewDto[]>([]);
	const [loading, setLoading] = useState(true);

	const load = useCallback(async () => {
		setLoading(true);
		try {
			const list = await api<
				CharacterReviewDto[] | { pending: CharacterReviewDto[] }
			>("/gm/reviews?status=pending");
			setReviews(
				(Array.isArray(list) ? list : (list.pending ?? [])).map((item) =>
					CharacterReviewDto.parse(item),
				),
			);
		} catch (error) {
			toast.error(isApiError(error) ? error.message : t("gm.reviews.empty"));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);

	async function decide(review: CharacterReviewDto, approve: boolean) {
		try {
			await api(`/gm/reviews/${review.id}/decide`, {
				method: "POST",
				body: JSON.stringify({ approve }),
			});
			toast.success(
				approve ? t("gm.reviews.approved") : t("gm.reviews.rejected"),
			);
			await load();
		} catch (error) {
			toast.error(errorText(error, "gm.reviews.decideFailed"));
		}
	}

	return (
		<AdminWorkbench>
			<div className="flex flex-col gap-3 xl:gap-4">
				<AdminWorkbenchHeader
					title={t("gm.reviews.title")}
					description={t("gm.reviews.description")}
				/>

				{loading ? (
					<ListSkeleton rows={3} />
				) : reviews.length === 0 ? (
					<EmptyState
						icon={ClipboardCheck}
						title={t("gm.reviews.empty")}
						description={t("gm.reviews.emptyHint")}
						className="rounded-xl bg-md-surface-container-low"
					/>
				) : (
					<div className="flex flex-col gap-3">
						<span className="px-1 text-label-large tabular-nums text-md-on-surface-variant">
							{t("gm.reviews.count", { count: reviews.length })}
						</span>
						<div className="overflow-clip rounded-lg-inc bg-md-surface-container-low">
							{reviews.map((review) => (
								<article
									key={review.id}
									className="grid gap-2.5 border-b border-md-outline-variant/35 px-4 py-3 last:border-b-0 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-4"
								>
									<div className="flex min-w-0 items-start gap-3.5">
										<Avatar
											size="md"
											className="rounded-md bg-md-tertiary-container"
										>
											<AvatarFallback className="text-title-medium-emph text-md-on-tertiary-container">
												{initialsOf(review.characterName)}
											</AvatarFallback>
										</Avatar>
										<div className="flex min-w-0 flex-col gap-1">
											<div className="flex flex-wrap items-center gap-2">
												<h2 className="min-w-0 truncate text-title-medium-emph text-md-on-surface">
													{review.characterName}
												</h2>
												<Badge variant="soft" tone="default" size="sm">
													<Link2 className="size-3" />
													{review.scope === "session"
														? t("gm.reviews.scopeSession")
														: t("gm.reviews.scopeModule")}
												</Badge>
											</div>
											<div className="truncate text-body-small text-md-on-surface-variant">
												{review.submittedByName ?? review.submittedByUserId} · v
												{review.submittedSheetVersion}
											</div>
											<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-label-medium tabular-nums text-md-on-surface-variant">
												<span className="truncate">
													{t("gm.reviews.target")}{" "}
													{review.targetName ?? review.targetId}
												</span>
												<span>
													{t("gm.reviews.submittedAt", {
														time: formatStamp(review.createdAt),
													})}
												</span>
											</div>
											<ReviewCreationSummary review={review} />
										</div>
									</div>

									<div className="flex flex-wrap gap-2 lg:shrink-0">
										<Button asChild variant="text" size="sm" className="text-md-tertiary">
											<Link
												to="/gm/characters/$characterId"
												params={{ characterId: review.characterId }}
												search={{ from: "/gm/reviews" }}
											>
												<ScrollText className="size-3.5" />
												{t("gm.library.view")}
											</Link>
										</Button>
										<Button
											type="button"
											variant="tonal"
											size="sm"
											onClick={() => void decide(review, true)}
										>
											<Check className="size-3.5" />
											{t("gm.reviews.approve")}
										</Button>
										<Button
											type="button"
											variant="outline"
											size="sm"
											onClick={() => void decide(review, false)}
										>
											<X className="size-3.5" />
											{t("gm.reviews.reject")}
										</Button>
									</div>
								</article>
							))}
						</div>
					</div>
				)}
			</div>
		</AdminWorkbench>
	);
}

function ReviewCreationSummary({ review }: { review: CharacterReviewDto }) {
	if (!review.creationRoll || !review.ruleId) {
		return null;
	}
	const Summary = getRuleComponent(review.ruleId)?.capabilities
		?.characterCreation?.reviewSummary;
	if (!Summary) {
		return null;
	}
	return (
		<Summary
			roll={review.creationRoll}
			submittedSheet={review.submittedSheet}
		/>
	);
}
