import { afterEach, describe, expect, test } from "bun:test";
import type { CatalogHandoutDto } from "@cogm/shared";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { EMPTY_LIST, type ExternalList } from "../src/features/map/host/types";
import type { MapHost } from "../src/features/map/host/types";
import { NotePanel } from "../src/features/map/notes/note-panel";
import { createSceneToolSettings } from "../src/features/map/scene-tools/settings";

afterEach(() => cleanup());

const handout = (id: string, title: string) =>
	({ id, title, content: "", imageAssetId: null }) as unknown as CatalogHandoutDto;

function list<T>(items: readonly T[]): ExternalList<T> {
	return { get: () => items, subscribe: () => () => {} };
}

function sessionWith(catalog: ExternalList<CatalogHandoutDto>) {
	const host = {
		kind: "module",
		getRuleId: () => null,
		characters: EMPTY_LIST,
		tokens: { sessionCharacters: null, moduleId: "m" },
		handouts: { catalog, granted: EMPTY_LIST },
		config: { save: async () => {} },
	} satisfies MapHost;
	return {
		host,
		sceneTools: createSceneToolSettings(),
		store: {
			getDoc: () => undefined,
			getDocs: () => [],
			subscribe: () => () => {},
			update: async () => {},
			remove: async () => {},
		},
	} as never;
}

describe("NotePanel handout picker", () => {
	test("offers the handouts of whichever host it is given (module editor: the module's own)", async () => {
		const view = render(
			<NotePanel
				session={sessionWith(list([handout("h1", "密室线索"), handout("h2", "老板的日记")]))}
			/>,
		);
		const trigger = view.getByRole("combobox", { name: "关联情报" });
		fireEvent.keyDown(trigger, { key: "Enter" });
		await waitFor(() => expect(view.queryAllByRole("option").length).toBeGreaterThan(0));
		const options = view.getAllByRole("option").map((node) => node.textContent);
		expect(options).toEqual(["不关联", "密室线索", "老板的日记"]);
	});

	test("an empty catalog leaves only the no-handout choice", async () => {
		const view = render(<NotePanel session={sessionWith(EMPTY_LIST)} />);
		fireEvent.keyDown(view.getByRole("combobox", { name: "关联情报" }), { key: "Enter" });
		await waitFor(() => expect(view.queryAllByRole("option").length).toBeGreaterThan(0));
		expect(view.getAllByRole("option").map((node) => node.textContent)).toEqual([
			"不关联",
		]);
	});
});
