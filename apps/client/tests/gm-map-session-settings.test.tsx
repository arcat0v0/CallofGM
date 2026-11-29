import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { SessionSettingsDefaults } from "@cogm/shared";
import { cleanup, fireEvent, render } from "@testing-library/react";

const sent: Array<{ type: string; payload: unknown }> = [];

mock.module("@/lib/session-socket", () => ({
	sendSessionCommand: (type: string, payload: unknown) => {
		sent.push({ type, payload });
		return "cmd";
	},
}));

const { GmSessionSettingsDialog } = await import(
	"../src/features/gm-console/gm-session-settings-dialog"
);
const { usePlayStore } = await import("../src/stores/play-store");

beforeEach(() => {
	sent.length = 0;
	usePlayStore.setState({ settings: { ...SessionSettingsDefaults } });
});

afterEach(() => {
	cleanup();
});

describe("GM 团设置：地图开关", () => {
	test("允许玩家绘图与共享光标各有开关，切换时整份设置经 session:settings 同步", () => {
		const { getByRole } = render(
			<GmSessionSettingsDialog open onOpenChange={() => undefined} />,
		);
		const drawings = getByRole("switch", { name: "允许玩家在地图上绘图" });
		const cursors = getByRole("switch", { name: "共享光标位置" });
		expect(drawings.getAttribute("aria-checked")).toBe("true");
		expect(cursors.getAttribute("aria-checked")).toBe("true");

		fireEvent.click(drawings);
		expect(sent.at(-1)).toEqual({
			type: "session:settings",
			payload: { ...SessionSettingsDefaults, allowPlayerDrawings: false },
		});

		fireEvent.click(cursors);
		expect(sent.at(-1)).toEqual({
			type: "session:settings",
			payload: { ...SessionSettingsDefaults, shareCursors: false },
		});
	});

	test("地图模式立绘开关默认关闭，切换时整份设置经 session:settings 同步", () => {
		const { getByRole } = render(
			<GmSessionSettingsDialog open onOpenChange={() => undefined} />,
		);
		const portraits = getByRole("switch", { name: "地图模式下显示立绘" });
		expect(portraits.getAttribute("aria-checked")).toBe("false");

		fireEvent.click(portraits);
		expect(sent.at(-1)).toEqual({
			type: "session:settings",
			payload: { ...SessionSettingsDefaults, showMapPortraits: true },
		});
	});

	test("开启后再次切换会关回去，且不改动其他设置", () => {
		usePlayStore.setState({
			settings: { ...SessionSettingsDefaults, showMapPortraits: true, shareCursors: false },
		});
		const { getByRole } = render(
			<GmSessionSettingsDialog open onOpenChange={() => undefined} />,
		);
		const portraits = getByRole("switch", { name: "地图模式下显示立绘" });
		expect(portraits.getAttribute("aria-checked")).toBe("true");

		fireEvent.click(portraits);
		expect(sent.at(-1)).toEqual({
			type: "session:settings",
			payload: { ...SessionSettingsDefaults, showMapPortraits: false, shareCursors: false },
		});
	});
});

test("only rules with a capability display their declared automation switch", () => {
	usePlayStore.setState({ ruleId: "coc7e" });
	const first = render(<GmSessionSettingsDialog open onOpenChange={() => undefined} />);
	expect(first.queryByRole("switch", { name: "全自动" })).toBeNull();
	first.unmount();
	usePlayStore.setState({ ruleId: "daggerheart" });
	const second = render(<GmSessionSettingsDialog open onOpenChange={() => undefined} />);
	const damage = second.getByRole("switch", { name: "自动应用伤害" });
	expect(damage.getAttribute("aria-checked")).toBe("false");
	fireEvent.click(damage);
	expect(sent.at(-1)).toMatchObject({ type: "session:settings", payload: { automationLevel: "auto-damage" } });
});
