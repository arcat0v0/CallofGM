/**
 * token 渲染器读取人物状态的来源。团内由 play store 实现；
 * 模组编辑器没有团内人物，传 `null` 即可（token 不显示资源条与状态）。
 */
import type { SnapshotCharacter } from "@cogm/shared";
import type { TokenCharacterInfo } from "./token-resources";

export interface TokenCharacterSource {
	get(characterId: string): TokenCharacterInfo | undefined;
	/** 人物表（状态 / 席位）变化时通知 */
	subscribe(listener: () => void): () => void;
}

export interface CharacterStoreLike {
	getState(): { characters: SnapshotCharacter[] };
	subscribe(
		listener: (
			state: { characters: SnapshotCharacter[] },
			previous: { characters: SnapshotCharacter[] },
		) => void,
	): () => void;
}

/** 从团内人物快照取状态：完整状态优先，其次按可见性裁剪后的公开状态，都没有则为 null */
export function characterInfo(
	character: SnapshotCharacter | undefined,
): TokenCharacterInfo | undefined {
	if (!character) {
		return undefined;
	}
	return {
		ruleId: character.ruleId,
		state: character.state ?? character.publicState ?? null,
	};
}

export function createPlayStoreCharacterSource(
	play: CharacterStoreLike,
): TokenCharacterSource {
	// 刷新所有 token 时会为每个 token 查一次人物：按人物表数组的引用缓存 id 索引，避免 O(token × 人物)
	let indexed: SnapshotCharacter[] | null = null;
	let index = new Map<string, SnapshotCharacter>();
	const lookup = (characterId: string): SnapshotCharacter | undefined => {
		const { characters } = play.getState();
		if (indexed !== characters) {
			indexed = characters;
			index = new Map(
				characters.map((character) => [character.characterId, character]),
			);
		}
		return index.get(characterId);
	};
	return {
		get: (characterId) => characterInfo(lookup(characterId)),
		subscribe: (listener) =>
			play.subscribe((state, previous) => {
				if (state.characters !== previous.characters) {
					listener();
				}
			}),
	};
}
