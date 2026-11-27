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
	return {
		get: (characterId) =>
			characterInfo(
				play
					.getState()
					.characters.find((character) => character.characterId === characterId),
			),
		subscribe: (listener) =>
			play.subscribe((state, previous) => {
				if (state.characters !== previous.characters) {
					listener();
				}
			}),
	};
}
