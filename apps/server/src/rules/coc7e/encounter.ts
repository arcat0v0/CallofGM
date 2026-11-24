import { coc7e, type TurnTrackerView } from "@cogm/shared";

/**
 * CoC 7e DEX 顺序遭遇的纯函数：排序、轮转、增删与对外视图。
 * 行动顺序按 DEX 降序，持有就绪火器者按 DEX + 50；同值时 DEX 高者在前，再按名字。
 */
type Encounter = coc7e.Coc7eEncounterState;
type Combatant = coc7e.Coc7eCombatant;

export function compareCombatants(a: Combatant, b: Combatant): number {
	const orderA = coc7e.coc7eCombatantOrder(a);
	const orderB = coc7e.coc7eCombatantOrder(b);
	if (orderA !== orderB) return orderB - orderA;
	if (a.dex !== b.dex) return b.dex - a.dex;
	if (a.name !== b.name) return a.name < b.name ? -1 : 1;
	return a.characterId < b.characterId
		? -1
		: a.characterId > b.characterId
			? 1
			: 0;
}

export function sortCombatants(combatants: readonly Combatant[]): Combatant[] {
	return [...combatants].sort(compareCombatants);
}

function activeId(encounter: Encounter): string | undefined {
	return encounter.combatants[encounter.turnIndex]?.characterId;
}

/** 以新的顺序重建遭遇，使指定角色继续作为当前行动者 */
function rebuild(
	encounter: Encounter,
	combatants: Combatant[],
	keepActive: string | undefined,
): Encounter {
	const index = combatants.findIndex(
		({ characterId }) => characterId === keepActive,
	);
	return { ...encounter, combatants, turnIndex: Math.max(0, index) };
}

/** 推进到下一位；越过队尾时轮次加一 */
export function advanceTurn(encounter: Encounter): Encounter {
	const length = encounter.combatants.length;
	const next = (encounter.turnIndex + 1) % length;
	return {
		...encounter,
		turnIndex: next,
		round: encounter.round + (next === 0 ? 1 : 0),
	};
}

export function addCombatant(
	encounter: Encounter,
	combatant: Combatant,
): Encounter {
	return rebuild(
		encounter,
		sortCombatants([...encounter.combatants, combatant]),
		activeId(encounter),
	);
}

/** 切换持枪就绪并重排，当前行动者保持不变 */
export function setFirearmReady(
	encounter: Encounter,
	characterId: string,
	ready: boolean,
): Encounter {
	return rebuild(
		encounter,
		sortCombatants(
			encounter.combatants.map((combatant) =>
				combatant.characterId === characterId
					? { ...combatant, firearmReady: ready }
					: combatant,
			),
		),
		activeId(encounter),
	);
}

export function setHidden(
	encounter: Encounter,
	characterId: string,
	hidden: boolean,
): Encounter {
	return {
		...encounter,
		combatants: encounter.combatants.map((combatant) =>
			combatant.characterId === characterId
				? { ...combatant, hidden }
				: combatant,
		),
	};
}

/** 移除一批参战者；当前行动者被移除时由其后一位接手，越过队尾则轮次加一，全部移除返回 null */
export function removeCombatants(
	encounter: Encounter,
	shouldRemove: (combatant: Combatant) => boolean,
): Encounter | null {
	const { combatants, turnIndex } = encounter;
	const remaining: Combatant[] = [];
	let nextActive: number | undefined;
	let activeKept = false;
	for (const [index, combatant] of combatants.entries()) {
		if (shouldRemove(combatant)) continue;
		if (index === turnIndex) activeKept = true;
		if (index >= turnIndex) nextActive ??= remaining.length;
		remaining.push(combatant);
	}
	if (remaining.length === combatants.length) return encounter;
	if (remaining.length === 0) return null;
	if (activeKept)
		return rebuild(encounter, remaining, combatants[turnIndex]?.characterId);
	return nextActive === undefined
		? { ...encounter, combatants: remaining, turnIndex: 0, round: encounter.round + 1 }
		: { ...encounter, combatants: remaining, turnIndex: nextActive };
}

/** GM 看到全部（隐藏者带标记）；其他人看不到隐藏者，行动者是隐藏者时不显示谁在行动 */
export function encounterTurnView(
	encounter: Encounter,
	isGm: boolean,
): TurnTrackerView {
	const { combatants, turnIndex, round } = encounter;
	return {
		mode: "dex-order",
		round,
		active: true,
		combatants: combatants.flatMap((combatant, index) =>
			isGm || !combatant.hidden
				? [
						{
							id: combatant.characterId,
							characterId: combatant.characterId,
							tokenId: null,
							name: combatant.name,
							kind: combatant.kind,
							hidden: combatant.hidden,
							acting: index === turnIndex,
							order: coc7e.coc7eCombatantOrder(combatant),
							badges: [
								...(combatant.firearmReady ? ["持枪就绪"] : []),
								...(index < turnIndex ? ["已行动"] : []),
							],
						},
					]
				: [],
		),
	};
}

/** 对非 GM 的遭遇状态：去掉隐藏的参战者，turnIndex 落在可见的当前（或其后第一个可见）行动者上 */
export function encounterForPlayers(encounter: Encounter): Encounter | null {
	const visible: Combatant[] = [];
	let turnIndex: number | undefined;
	for (const [index, combatant] of encounter.combatants.entries()) {
		if (combatant.hidden) continue;
		if (index >= encounter.turnIndex && turnIndex === undefined)
			turnIndex = visible.length;
		visible.push(combatant);
	}
	if (visible.length === 0) return null;
	return { ...encounter, combatants: visible, turnIndex: turnIndex ?? 0 };
}
