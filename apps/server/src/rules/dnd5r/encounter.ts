import type { dnd5r, TurnTrackerView } from "@cogm/shared";

/**
 * D&D 5R 先攻遭遇的纯函数：排序、轮转、增删与对外视图。
 * 状态存于 `sessions.rule_state_json`（EncounterState），不依赖运行时。
 */
type Encounter = dnd5r.EncounterState;
type Combatant = dnd5r.EncounterCombatant;

/** 先攻值降序；同值按敏捷值降序，再按名字，最后按角色 ID 保证稳定 */
export function compareCombatants(a: Combatant, b: Combatant): number {
	if (a.initiative !== b.initiative) return b.initiative - a.initiative;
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

/** 以新的参战者顺序重建遭遇，使指定角色继续作为当前行动者 */
function rebuild(
	encounter: Encounter,
	combatants: Combatant[],
	activeId: string | undefined,
): Encounter {
	const index = combatants.findIndex(
		({ characterId }) => characterId === activeId,
	);
	return { ...encounter, combatants, turnIndex: Math.max(0, index) };
}

export function activeCombatant(encounter: Encounter): Combatant | undefined {
	return encounter.combatants[encounter.turnIndex];
}

/** 推进到下一个未延迟的参战者；越过队尾时轮次加一。没有任何未延迟者返回 null */
export function advanceTurn(encounter: Encounter): Encounter | null {
	const { combatants, turnIndex } = encounter;
	const length = combatants.length;
	for (let step = 1; step <= length; step++) {
		const next = (turnIndex + step) % length;
		if (combatants[next]?.delayed) continue;
		return {
			...encounter,
			turnIndex: next,
			turnTick: (encounter.turnTick ?? 0) + 1,
			round: encounter.round + (turnIndex + step >= length ? 1 : 0),
		};
	}
	return null;
}

export function addCombatant(
	encounter: Encounter,
	combatant: Combatant,
): Encounter {
	const activeId = activeCombatant(encounter)?.characterId;
	return rebuild(
		encounter,
		sortCombatants([...encounter.combatants, combatant]),
		activeId,
	);
}

/** 重设先攻值并重排，当前行动者保持不变 */
export function setInitiative(
	encounter: Encounter,
	characterId: string,
	initiative: number,
): Encounter {
	const activeId = activeCombatant(encounter)?.characterId;
	return rebuild(
		encounter,
		sortCombatants(
			encounter.combatants.map((combatant) =>
				combatant.characterId === characterId
					? { ...combatant, initiative }
					: combatant,
			),
		),
		activeId,
	);
}

export function patchCombatant(
	encounter: Encounter,
	characterId: string,
	patch: Partial<Pick<Combatant, "hidden" | "delayed">>,
): Encounter {
	return {
		...encounter,
		combatants: encounter.combatants.map((combatant) =>
			combatant.characterId === characterId
				? { ...combatant, ...patch }
				: combatant,
		),
	};
}

/**
 * 移除一批参战者（离场、被删除）。当前行动者被移除时由其后的第一个未延迟者接手，
 * 越过队尾则轮次加一；全部移除时返回 null（遭遇结束）。
 */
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
		if (index >= turnIndex && nextActive === undefined && !combatant.delayed)
			nextActive = remaining.length;
		remaining.push(combatant);
	}
	if (remaining.length === combatants.length) return encounter;
	if (remaining.length === 0) return null;
	if (activeKept) {
		return rebuild(
			encounter,
			remaining,
			combatants[turnIndex]?.characterId,
		);
	}
	if (nextActive !== undefined) {
		return { ...encounter, combatants: remaining, turnIndex: nextActive };
	}
	// 后面没有可行动者：回到队首第一个未延迟者并进入下一轮，全部延迟时强制恢复队首
	const wrapped = remaining.findIndex(({ delayed }) => !delayed);
	if (wrapped === -1) {
		return {
			...encounter,
			round: encounter.round + 1,
			turnIndex: 0,
			combatants: remaining.map((combatant, index) =>
				index === 0 ? { ...combatant, delayed: false } : combatant,
			),
		};
	}
	return {
		...encounter,
		combatants: remaining,
		turnIndex: wrapped,
		round: encounter.round + 1,
	};
}

/** 延迟的参战者恢复后紧排在当前行动者之后，先攻值取当前行动者的值以保持顺序有序 */
export function resumeCombatant(
	encounter: Encounter,
	characterId: string,
): Encounter {
	const active = activeCombatant(encounter);
	const target = encounter.combatants.find(
		(combatant) => combatant.characterId === characterId,
	);
	if (!active || !target) return encounter;
	const rest = encounter.combatants.filter(
		(combatant) => combatant.characterId !== characterId,
	);
	const activeIndex = rest.findIndex(
		({ characterId: id }) => id === active.characterId,
	);
	rest.splice(activeIndex + 1, 0, {
		...target,
		delayed: false,
		initiative: active.initiative,
	});
	return rebuild(encounter, rest, active.characterId);
}

/**
 * 规则状态投影为通用回合视图。GM 看到全部（隐藏者带标记），其他人看不到隐藏的参战者，
 * 且当前行动者是隐藏者时对玩家不显示谁在行动。
 */
export function encounterTurnView(
	encounter: Encounter,
	isGm: boolean,
): TurnTrackerView {
	const { combatants, turnIndex, round } = encounter;
	return {
		mode: "initiative",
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
							order: combatant.initiative,
							badges: combatant.delayed
								? ["延迟"]
								: index < turnIndex
									? ["已行动"]
									: [],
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
