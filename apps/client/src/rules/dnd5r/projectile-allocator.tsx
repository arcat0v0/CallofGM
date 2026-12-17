import type { dnd5r } from "@cogm/shared";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export function seedProjectileAllocations(
	targetIds: string[],
	maxCount: number,
): Record<string, number> {
	const unique = [...new Set(targetIds)].slice(0, maxCount);
	if (!unique.length) return {};
	if (unique.length === 1) return { [unique[0]!]: maxCount };
	const result: Record<string, number> = {};
	const base = Math.floor(maxCount / unique.length);
	let rem = maxCount % unique.length;
	for (const id of unique) {
		result[id] = base + (rem > 0 ? 1 : 0);
		if (rem > 0) rem--;
	}
	return result;
}

export function toProjectileList(
	allocations: Record<string, number>,
): dnd5r.ProjectileAllocation[] {
	return Object.entries(allocations)
		.filter(([, count]) => count > 0)
		.map(([characterId, count]) => ({ characterId, count }));
}

export function ProjectileAllocator({
	profile,
	characters,
	allocations,
	onChange,
}: {
	profile: dnd5r.ProjectileProfile;
	characters: { characterId: string; name: string }[];
	allocations: Record<string, number>;
	onChange: (next: Record<string, number>) => void;
}) {
	const kindLabel = t(`dndProjectile.kind.${profile.kind}`);
	const allocated = Object.values(allocations).reduce((sum, n) => sum + n, 0);
	const remaining = profile.count - allocated;
	const exceeded = allocated > profile.count;

	function adjust(characterId: string, delta: number) {
		const current = allocations[characterId] ?? 0;
		const nextValue = Math.max(0, current + delta);
		if (delta > 0 && allocated + delta > profile.count) return;
		const next = { ...allocations };
		if (nextValue === 0) delete next[characterId];
		else next[characterId] = nextValue;
		onChange(next);
	}

	function assignRemaining(characterId: string) {
		if (remaining <= 0) return;
		onChange({
			...allocations,
			[characterId]: (allocations[characterId] ?? 0) + remaining,
		});
	}

	function splitEven() {
		const activeIds = Object.keys(allocations).filter(
			(id) => (allocations[id] ?? 0) > 0,
		);
		const pool = activeIds.length
			? activeIds
			: characters.map(({ characterId }) => characterId);
		onChange(seedProjectileAllocations(pool, profile.count));
	}

	return (
		<fieldset className="flex flex-col gap-2">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<legend className="text-label-large">
					{t("dndProjectile.title", { kind: kindLabel })} ·{" "}
					<span className={exceeded ? "text-danger" : "text-foreground-secondary"}>
						{t("dndProjectile.quota", { allocated, max: profile.count })}
					</span>
				</legend>
				{characters.length > 0 && (
					<div className="flex items-center gap-1">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={splitEven}
						>
							{t("dndProjectile.splitEven")}
						</Button>
						<Button
							type="button"
							size="sm"
							variant="ghost"
							disabled={allocated === 0}
							onClick={() => onChange({})}
						>
							{t("dndProjectile.clear")}
						</Button>
					</div>
				)}
			</div>
			{exceeded && (
				<p className="text-body-small text-danger">
					{t("dndProjectile.exceeded", { max: profile.count })}
				</p>
			)}
			{!exceeded && allocated === 0 && (
				<p className="text-body-small text-foreground-secondary">
					{t("dndProjectile.emptyHint", { max: profile.count })}
				</p>
			)}
			<div className="flex flex-col gap-1.5">
				{characters.map((character) => {
					const count = allocations[character.characterId] ?? 0;
					return (
						<div
							key={character.characterId}
							className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-md-surface-container-low px-3 py-1.5"
						>
							<div className="flex items-center gap-2">
								<span className="text-body-medium">{character.name}</span>
								{count > 0 && (
									<span className="rounded-full bg-md-secondary-container px-2 py-0.5 text-label-small text-md-on-secondary-container">
										{t("dndProjectile.countBadge", { count })}
									</span>
								)}
							</div>
							<div className="flex items-center gap-1">
								<Button
									type="button"
									size="sm"
									variant="outline"
									aria-label={t("dndProjectile.decrease", {
										name: character.name,
										kind: kindLabel,
									})}
									disabled={count <= 0}
									onClick={() => adjust(character.characterId, -1)}
								>
									-
								</Button>
								<span className="min-w-6 text-center text-label-large tabular-nums">
									{count}
								</span>
								<Button
									type="button"
									size="sm"
									variant="outline"
									aria-label={t("dndProjectile.increase", {
										name: character.name,
										kind: kindLabel,
									})}
									disabled={remaining <= 0}
									onClick={() => adjust(character.characterId, 1)}
								>
									+
								</Button>
								<Button
									type="button"
									size="sm"
									variant="ghost"
									disabled={remaining <= 0}
									onClick={() => assignRemaining(character.characterId)}
								>
									{t("dndProjectile.allToTarget")}
								</Button>
							</div>
						</div>
					);
				})}
			</div>
		</fieldset>
	);
}
