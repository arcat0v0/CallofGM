import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ChatMessage } from "../src/features/chat/types";
import { MapFloatingDialogue } from "../src/features/map/layout/map-floating-dialogue";
import { DIALOGUE_MIN_MS, dialogueDisplayMs } from "../src/features/map/layout/map-dialogue";
import { usePlayStore } from "../src/stores/play-store";

function message(id: string, body: string, extra: Partial<ChatMessage> = {}): ChatMessage {
	return {
		id,
		sortKey: id,
		speakerName: "主持人",
		speakerRoleLabel: "",
		body,
		tone: "ic",
		...extra,
	} as ChatMessage;
}

function setMessages(messages: ChatMessage[]) {
	act(() => {
		usePlayStore.setState({ messages });
	});
}

function Dialogue() {
	return (
		<MapFloatingDialogue
			render={(item) => <p data-testid="line">{`${item.speakerName}：${item.body}`}</p>}
		/>
	);
}

beforeEach(() => {
	usePlayStore.getState().reset();
});

afterEach(() => {
	cleanup();
	jest.useRealTimers();
});

describe("地图浮动对话框", () => {
	test("进入地图时已有的旧句子不弹出，新的演绎发言到来时出现", () => {
		usePlayStore.setState({ messages: [message("m1", "旧的一句")] });
		const view = render(<Dialogue />);
		expect(view.queryByTestId("line")).toBeNull();

		setMessages([message("m1", "旧的一句"), message("m2", "新的一句")]);
		expect(view.getByTestId("line").textContent).toBe("主持人：新的一句");
	});

	test("还没有任何消息时挂载，第一句话也会出现", () => {
		const view = render(<Dialogue />);
		expect(view.queryByTestId("line")).toBeNull();
		setMessages([message("m1", "第一句")]);
		expect(view.getByTestId("line").textContent).toBe("主持人：第一句");
	});

	test("场外发言与待审查的发言不进入对话框", () => {
		const view = render(<Dialogue />);
		setMessages([message("m1", "闲聊", { tone: "ooc" })]);
		expect(view.queryByTestId("line")).toBeNull();
		setMessages([message("m1", "闲聊", { tone: "ooc" }), message("m2", "审查中", { pending: true })]);
		expect(view.queryByTestId("line")).toBeNull();
	});

	test("点收起按钮立即收起，下一句话到来时重新出现", () => {
		const view = render(<Dialogue />);
		setMessages([message("m1", "第一句")]);
		fireEvent.click(view.getByRole("button", { name: "收起对话框" }));
		expect(view.queryByTestId("line")).toBeNull();

		setMessages([message("m1", "第一句"), message("m2", "第二句")]);
		expect(view.getByTestId("line").textContent).toBe("主持人：第二句");
	});

	test("显示一段时间后自动收起", () => {
		jest.useFakeTimers();
		const view = render(<Dialogue />);
		setMessages([message("m1", "很快会消失")]);
		expect(view.getByTestId("line")).toBeTruthy();

		act(() => {
			jest.advanceTimersByTime(dialogueDisplayMs("很快会消失") - 1);
		});
		expect(view.queryByTestId("line")).not.toBeNull();
		act(() => {
			jest.advanceTimersByTime(2);
		});
		expect(view.queryByTestId("line")).toBeNull();
		expect(dialogueDisplayMs("很快会消失")).toBeGreaterThanOrEqual(DIALOGUE_MIN_MS);
	});
});
