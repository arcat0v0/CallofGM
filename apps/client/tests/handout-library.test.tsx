import { beforeEach, describe, expect, test } from "bun:test";
import type { GrantedHandoutDto } from "@cogm/shared";
import { render } from "@testing-library/react";
import { HandoutLibrary } from "../src/features/session-live/handout-library";
import { usePlayStore } from "../src/stores/play-store";

const handout: GrantedHandoutDto = {
	grantId: "g1",
	handout: {
		id: "h1",
		title: "旧照片",
		content: "背面有一行褪色的字。",
		imageAssetId: null,
	},
	isPublic: true,
	grantedAt: 1_700_000_000_000,
	read: false,
};

beforeEach(() => {
	usePlayStore.getState().reset();
	usePlayStore.setState({ handouts: [handout] });
});

describe("handout library", () => {
	test("marks the displayed handout as read", () => {
		render(
			<HandoutLibrary
				handouts={[handout]}
				open
				onOpenChange={() => undefined}
			/>,
		);

		expect(usePlayStore.getState().handouts[0]?.read).toBe(true);
	});
	test("renders Markdown in the player handout detail", () => {
		const formatted = {
			...handout,
			handout: {
				...handout.handout,
				content:
					"## 到站记录\n\n- **署名**：镰仓\n- `静眠山`\n\n|时间|地点|\n|---|---|\n|13:10|商店|",
			},
		};
		const view = render(
			<HandoutLibrary
				handouts={[formatted]}
				open
				onOpenChange={() => undefined}
			/>,
		);
		expect(view.getByRole("heading", { name: "到站记录" })).toBeDefined();
		expect(view.getByText("署名").tagName).toBe("STRONG");
		expect(view.getByText("静眠山").tagName).toBe("CODE");
		expect(view.getByRole("table")).toBeDefined();
	});
});
