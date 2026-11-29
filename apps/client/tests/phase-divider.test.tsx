import { describe, expect, test } from "bun:test";
import { render } from "@testing-library/react";
import { ChatMessageCard } from "@/features/chat/chat-message-card";
import { SystemMessageCard } from "@/features/chat/system-message-card";

const message = {
	id: "phase-1",
	speakerName: "KP",
	speakerRoleLabel: "KP",
	avatarInitials: "K",
	avatarBg: "#1f1f1f",
	avatarFg: "#ffffff",
	body: "演绎时间",
	time: "13:06",
	phase: { label: "演绎时间" },
	isSystem: true,
};

describe("phase record readability", () => {
	test("uses a high-contrast bounded label and brighter phase title", () => {
		const { container } = render(<SystemMessageCard message={message} />);
		const label = [...container.querySelectorAll("span")].find(
			(node) => node.textContent === "阶段 · 记录 / PHASE RECORD",
		);
		expect(label).toBeTruthy();
		expect(label?.className).toContain("border");
		expect(label?.className).toContain("font-semibold");
		const title = container.querySelector("h2");
		expect(title?.textContent).toBe("演绎时间");
		expect(title?.className).toContain("drop-shadow");
		const ornaments = [...container.querySelectorAll("[data-phase-ornament]")];
		expect(ornaments).toHaveLength(3);
		for (const ornament of ornaments) {
			expect((ornament as HTMLElement).style.maskImage).toContain(".svg");
		}
		expect(container.querySelector('img[src*="cthulhu/"]')).toBeNull();
	});

	test("flat chat renders a compact record with a single sigil", () => {
		const view = render(<ChatMessageCard message={message} variant="flat" />);
		expect(view.getByText("阶段 · 记录")).toBeTruthy();
		expect(view.getByText("13:06")).toBeTruthy();
		expect(view.getByRole("heading", { name: "演绎时间" }).className).toContain(
			"text-title-small-emph",
		);
		expect(view.container.querySelectorAll("[data-phase-ornament]")).toHaveLength(1);
	});
});
