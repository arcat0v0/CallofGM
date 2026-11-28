import { describe, expect, test } from "bun:test";
import type { SnapshotCharacter } from "@cogm/shared";
import {
	type CharacterStoreLike,
	createPlayStoreCharacterSource,
} from "../src/features/map/tokens/character-source";

function character(id: string, hp: number): SnapshotCharacter {
	return {
		characterId: id,
		ruleId: "coc7e",
		state: { hp },
		publicState: null,
	} as unknown as SnapshotCharacter;
}

function fakeStore(initial: SnapshotCharacter[]) {
	let state = { characters: initial };
	const listeners = new Set<
		(
			next: { characters: SnapshotCharacter[] },
			previous: { characters: SnapshotCharacter[] },
		) => void
	>();
	const store: CharacterStoreLike = {
		getState: () => state,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	return {
		store,
		set(next: SnapshotCharacter[]) {
			const previous = state;
			state = { characters: next };
			for (const listener of listeners) {
				listener(state, previous);
			}
		},
		touchOther() {
			const previous = state;
			state = { ...state };
			for (const listener of listeners) {
				listener(state, previous);
			}
		},
	};
}

describe("createPlayStoreCharacterSource", () => {
	test("looks characters up by id and reports their rule and state", () => {
		const { store } = fakeStore([character("a", 5), character("b", 9)]);
		const source = createPlayStoreCharacterSource(store);
		expect(source.get("b")).toEqual({ ruleId: "coc7e", state: { hp: 9 } });
		expect(source.get("missing")).toBeUndefined();
	});

	test("sees a replaced character table without stale lookups", () => {
		const fake = fakeStore([character("a", 5)]);
		const source = createPlayStoreCharacterSource(fake.store);
		expect(source.get("a")?.state).toEqual({ hp: 5 });
		fake.set([character("a", 2), character("c", 7)]);
		expect(source.get("a")?.state).toEqual({ hp: 2 });
		expect(source.get("c")?.state).toEqual({ hp: 7 });
	});

	test("only notifies when the character table itself changed", () => {
		const fake = fakeStore([character("a", 5)]);
		const source = createPlayStoreCharacterSource(fake.store);
		let calls = 0;
		source.subscribe(() => {
			calls += 1;
		});
		fake.touchOther();
		expect(calls).toBe(0);
		fake.set([character("a", 1)]);
		expect(calls).toBe(1);
	});
});
