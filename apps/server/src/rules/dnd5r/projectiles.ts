import { dnd5r } from "@cogm/shared";
import { AppError } from "@/platform/errors/app-error";
import type { RuntimeCharacter } from "../rule-system";

type Character = RuntimeCharacter<dnd5r.CharacterSheet, dnd5r.SessionState>;

export interface ProjectilePlan {
	profile: dnd5r.ProjectileProfile;
	allocations: dnd5r.ProjectileAllocation[];
	allocated: number;
	targetIds: string[];
}

function invalid(message: string): never {
	throw new AppError("DND_ACTIVITY_INVALID", message, 400);
}

export function resolveProjectilePlan(
	choice: dnd5r.ActivityChoice,
	actor: Character,
	slotLevel: number,
	inputAllocations: dnd5r.ProjectileAllocation[] | undefined,
	inputTargetIds: string[],
): ProjectilePlan | undefined {
	const profile = dnd5r.activityProjectiles(choice, {
		characterLevel: actor.sheet.level,
		slotLevel,
	});
	if (!profile) {
		if (inputAllocations !== undefined)
			invalid("This activity does not support projectile allocations");
		return undefined;
	}
	if (inputAllocations !== undefined) {
		if (inputAllocations.length === 0)
			invalid("At least one projectile allocation is required");
		const seen = new Set<string>();
		let allocated = 0;
		for (const entry of inputAllocations) {
			if (seen.has(entry.characterId))
				invalid("Duplicate target in projectile allocations");
			seen.add(entry.characterId);
			allocated += entry.count;
		}
		if (allocated > profile.count)
			invalid("Too many projectiles allocated");
		return {
			profile,
			allocations: inputAllocations,
			allocated,
			targetIds: [...seen],
		};
	}
	const uniqueIds = [...new Set(inputTargetIds)];
	if (uniqueIds.length === 0) {
		return {
			profile,
			allocations: [],
			allocated: profile.count,
			targetIds: [],
		};
	}
	if (uniqueIds.length > profile.count)
		invalid("Too many projectiles allocated");
	return {
		profile,
		allocations: uniqueIds.map((characterId) => ({ characterId, count: 1 })),
		allocated: uniqueIds.length,
		targetIds: uniqueIds,
	};
}

export function expandProjectileTargets(
	plan: ProjectilePlan,
	targets: Character[],
): (Character | undefined)[] {
	if (plan.allocations.length === 0)
		return Array.from({ length: plan.allocated }, () => undefined);
	const byId = new Map(targets.map((target) => [target.id, target]));
	const expanded: (Character | undefined)[] = [];
	for (const { characterId, count } of plan.allocations) {
		const target = byId.get(characterId);
		for (let i = 0; i < count; i++) expanded.push(target);
	}
	return expanded;
}

export function sliceProjectileCard(
	card: dnd5r.ActivityCard,
	character: Character,
): dnd5r.ActivityCard {
	const targetItems = card.projectiles?.items.filter(
		(item) => item.characterId === character.id,
	) ?? [];
	const targetAttacks = card.attacks.filter(
		(attack) => attack.characterId === character.id,
	);
	return {
		...card,
		targets: [{ id: character.id, name: character.name }],
		attacks: targetAttacks,
		rolls: targetItems.flatMap((item) => item.rolls),
		projectiles: card.projectiles
			? {
					...card.projectiles,
					allocated: Math.max(1, targetItems.length),
					items: targetItems,
				}
			: undefined,
		requests: [],
		resolved: [],
	};
}

export function projectileDamageParts(
	item: NonNullable<dnd5r.ActivityCard["projectiles"]>["items"][number],
): { type: dnd5r.DamageType; amount: number }[] {
	const parts = new Map<dnd5r.DamageType, number>();
	for (const roll of item.rolls) {
		parts.set(roll.type, (parts.get(roll.type) ?? 0) + roll.total);
	}
	return [...parts].map(([type, amount]) => ({ type, amount }));
}
