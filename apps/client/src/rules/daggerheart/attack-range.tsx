import { daggerheart as dh } from "@cogm/shared";
import { useEffect, useState } from "react";
import { fetchContentEntry } from "@/features/content-library/content-api";
import { useActiveMapSession } from "@/features/map/active-session";
import {
	useEngineSelection,
	useEngineTargets,
	useTokenDocsVersion,
} from "@/features/map/map-session";
import { createMeasureContext } from "@/features/map/measure/measure-context";
import { tokenCenter } from "@/features/map/tokens/token-geometry";
import { t } from "@/i18n";

type Weapon = dh.CharacterSheet["primaryWeapon"];

export function useWeapon(choice: Weapon | undefined) {
	const custom = choice && "custom" in choice ? choice.custom : null;
	const packId = choice && "packId" in choice ? choice.packId : undefined;
	const entryId = choice && "entryId" in choice ? choice.entryId : undefined;
	const key = JSON.stringify([packId, entryId]);
	const [loaded, setLoaded] = useState<{
		key: string;
		name: string;
		data: unknown;
	}>();
	useEffect(() => {
		if (!packId || !entryId) return;
		let active = true;
		void fetchContentEntry(packId, entryId)
			.then((entry) => {
				if (active) setLoaded({ key, name: entry.name, data: entry.data });
			})
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [key, packId, entryId]);
	const entry = custom ?? (loaded?.key === key ? loaded : undefined);
	if (!entry) return;
	const parsed = dh.WeaponEntry.safeParse(entry.data);
	if (parsed.success) return { name: entry.name, ...parsed.data };
}

export function useMapAttackTarget(actorId: string) {
	const session = useActiveMapSession();
	const ids = useEngineTargets(session);
	useTokenDocsVersion(session);
	const tokens = session?.store.getDocs("tokens") ?? [];
	const targets = [
		...new Set(
			tokens
				.filter((token) => ids.includes(token.id))
				.map((token) => token.characterId)
				.filter((id): id is string => Boolean(id && id !== actorId)),
		),
	];
	return targets.length === 1 ? targets[0] : undefined;
}

export function AttackRangeHint({
	actorId,
	targetId,
	choice,
}: {
	actorId: string;
	targetId: string;
	choice: Weapon | undefined;
}) {
	const session = useActiveMapSession();
	useTokenDocsVersion(session);
	const targets = useEngineTargets(session);
	const selection = useEngineSelection(session);
	const weapon = useWeapon(choice);
	const config = session?.store.getMapConfig();
	if (!targetId || !session || !config) return null;
	const tokens = session.store.getDocs("tokens");
	const origins = tokens.filter((token) => token.characterId === actorId);
	const selected = origins.find((token) => selection.includes(token.id));
	const origin = selected ?? (origins.length === 1 ? origins[0] : undefined);
	const destinations = tokens.filter(
		(token) => token.characterId === targetId,
	);
	const marked = destinations.filter((token) => targets.includes(token.id));
	const destination =
		marked.length === 1
			? marked[0]
			: destinations.length === 1
				? destinations[0]
				: undefined;
	if (!origin || !destination) return null;
	const { grid, policy, diagonals, rangeProfile } = createMeasureContext(
		config,
		dh.daggerheartMeasurementPolicy,
	);
	const points = [
		tokenCenter(origin, grid.size),
		tokenCenter(destination, grid.size),
	];
	const distance = grid.measurePath(points, policy, diagonals).total;
	const band = policy.rangeBand?.(distance, {
		gridDistance: grid.distance,
		rangeProfile,
	});
	const index = dh.RangeBand.options.findIndex(
		(value) => `daggerheart.range.${value}` === band,
	);
	if (index < 0 || !band) return null;
	const outside =
		weapon && index > dh.RangeBand.options.indexOf(weapon.range);
	return (
		<p
			aria-live="polite"
			className={
				outside
					? "text-body-small text-warning-soft-foreground"
					: "text-body-small text-md-on-surface-variant"
			}
		>
			{t("daggerheart.roll.rangeHint", { band: t(band) })}
			{outside &&
				` · ${t("daggerheart.roll.outOfRange", { band: t(`daggerheart.range.${weapon.range}`) })}`}
		</p>
	);
}
