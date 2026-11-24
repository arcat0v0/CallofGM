import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { SchemeIsland } from "../src/components/shared/scheme-island";
import { SystemMessageCard } from "../src/features/chat/system-message-card";
import {
	gmFloatingCard,
	gmFloatingCardIsland,
} from "../src/features/gm-console/gm-styles";
import {
	readDocumentScheme,
	useDocumentScheme,
} from "../src/lib/document-scheme";

afterEach(() => {
	cleanup();
	document.documentElement.removeAttribute("data-scheme");
});

describe("dark scheme island", () => {
	test("SchemeIsland marks its subtree as a dark island without affecting layout", () => {
		const { getByTestId } = render(
			<SchemeIsland data-testid="island">
				<span>stage</span>
			</SchemeIsland>,
		);
		const island = getByTestId("island");
		expect(island.getAttribute("data-scheme-island")).toBe("dark");
		expect(island.className).toContain("contents");
	});

	test("GM floating cards carry the island marker and a named shadow token", () => {
		expect(gmFloatingCardIsland["data-scheme-island"]).toBe("dark");
		expect(gmFloatingCard.split(" ")).toContain("shadow-gm-float");
	});

	test("phase banner is a dark island", () => {
		const { container } = render(
			<SystemMessageCard
				message={
					{
						id: "m1",
						eventId: 1,
						speakerName: "KP",
						speakerRoleLabel: "KP",
						body: "第一幕",
						time: "12:00",
						phase: { label: "第一幕" },
					} as never
				}
			/>,
		);
		const banner = container.querySelector("[data-scheme-island]");
		expect(banner?.getAttribute("data-scheme-island")).toBe("dark");
		expect(banner?.textContent).toContain("第一幕");
	});
});

describe("document scheme", () => {
	test("reads data-scheme and defaults to dark", () => {
		expect(readDocumentScheme()).toBe("dark");
		document.documentElement.setAttribute("data-scheme", "light");
		expect(readDocumentScheme()).toBe("light");
	});

	test("hook follows attribute changes", async () => {
		let seen = "";
		function Probe() {
			seen = useDocumentScheme();
			return null;
		}
		render(<Probe />);
		expect(seen).toBe("dark");
		await act(async () => {
			document.documentElement.setAttribute("data-scheme", "light");
			await new Promise((resolve) => setTimeout(resolve, 20));
		});
		expect(seen).toBe("light");
	});
});
