import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { MessageList } from "../src/features/chat/message-list";
import type { ChatMessage } from "../src/features/chat/types";

function makeMessage(id: string, body = id): ChatMessage {
	return {
		id,
		sortKey: 0,
		speakerName: "侦察员",
		speakerRoleLabel: "PC",
		avatarInitials: "侦",
		avatarBg: "bg-md-primary-container",
		avatarFg: "text-md-on-primary-container",
		body,
		time: "12:00",
	};
}

class FakeResizeObserver {
	static instances: FakeResizeObserver[] = [];
	readonly targets = new Set<Element>();
	disconnected = false;

	constructor(private readonly callback: ResizeObserverCallback) {
		FakeResizeObserver.instances.push(this);
	}

	observe(target: Element): void {
		this.targets.add(target);
	}

	unobserve(target: Element): void {
		this.targets.delete(target);
	}

	disconnect(): void {
		this.disconnected = true;
		this.targets.clear();
	}

	trigger(): void {
		if (this.disconnected) return;
		this.callback([], this as unknown as ResizeObserver);
	}
}

const originalResizeObserver = globalThis.ResizeObserver;

function attachScrollMetrics(
	element: HTMLElement,
	initial: { scrollHeight: number; clientHeight: number; scrollTop?: number },
) {
	let scrollHeight = initial.scrollHeight;
	let clientHeight = initial.clientHeight;
	let scrollTop = initial.scrollTop ?? 0;
	let scrollTopWrites = 0;

	Object.defineProperty(element, "scrollHeight", {
		configurable: true,
		get: () => scrollHeight,
	});
	Object.defineProperty(element, "clientHeight", {
		configurable: true,
		get: () => clientHeight,
	});
	Object.defineProperty(element, "scrollTop", {
		configurable: true,
		get: () => scrollTop,
		set: (next: number) => {
			scrollTopWrites += 1;
			scrollTop = next;
		},
	});

	return {
		setScrollHeight(next: number) {
			scrollHeight = next;
		},
		setClientHeight(next: number) {
			clientHeight = next;
		},
		setScrollTop(next: number) {
			scrollTop = next;
		},
		getScrollTop() {
			return scrollTop;
		},
		getScrollTopWrites() {
			return scrollTopWrites;
		},
	};
}

afterEach(() => {
	cleanup();
	FakeResizeObserver.instances = [];
	globalThis.ResizeObserver = originalResizeObserver;
});

describe("MessageList stickToBottom with in-place card growth", () => {
	test("keeps latest card visible when content grows or viewport shrinks while stuck to bottom", () => {
		globalThis.ResizeObserver =
			FakeResizeObserver as unknown as typeof ResizeObserver;
		const messages = [makeMessage("m1"), makeMessage("m2", "CoC7 攻击卡")];
		const rendered = render(<MessageList messages={messages} stickToBottom />);
		const container = rendered.container.querySelector(
			'[data-slot="message-list"]',
		) as HTMLElement;
		const content = rendered.container.querySelector(
			'[data-slot="message-list-content"]',
		) as HTMLElement;

		expect(FakeResizeObserver.instances).toHaveLength(1);
		const observer = FakeResizeObserver.instances[0]!;
		expect(observer.targets.has(content)).toBe(true);
		expect(observer.targets.has(container)).toBe(true);

		const metrics = attachScrollMetrics(container, {
			scrollHeight: 600,
			clientHeight: 300,
			scrollTop: 300,
		});
		fireEvent.scroll(container);

		// GM clicks counterattack: existing card grows taller without adding a new message
		metrics.setScrollHeight(760);
		observer.trigger();
		expect(metrics.getScrollTop()).toBe(460);

		// Repeated observer notifications at the same size do not rewrite scrollTop (no loop)
		const writesAfterGrowth = metrics.getScrollTopWrites();
		observer.trigger();
		expect(metrics.getScrollTopWrites()).toBe(writesAfterGrowth);

		// Viewport / container shrinks while stuck to bottom
		metrics.setClientHeight(240);
		observer.trigger();
		expect(metrics.getScrollTop()).toBe(520);

		rendered.unmount();
		expect(observer.disconnected).toBe(true);
	});

	test("preserves scroll position when user scrolled up and resumes sticking after returning to bottom", () => {
		globalThis.ResizeObserver =
			FakeResizeObserver as unknown as typeof ResizeObserver;
		const messages = [makeMessage("m1"), makeMessage("m2")];
		const rendered = render(<MessageList messages={messages} stickToBottom />);
		const container = rendered.container.querySelector(
			'[data-slot="message-list"]',
		) as HTMLElement;
		const observer = FakeResizeObserver.instances[0]!;

		const metrics = attachScrollMetrics(container, {
			scrollHeight: 600,
			clientHeight: 300,
			scrollTop: 100,
		});
		// User scrolls up to read history (200px away from bottom >= 48px threshold)
		fireEvent.scroll(container);

		// Card expands while user is reading history -> must NOT steal scroll position
		metrics.setScrollHeight(760);
		observer.trigger();
		expect(metrics.getScrollTop()).toBe(100);

		// User scrolls back near bottom (20px away < 48px threshold)
		metrics.setScrollTop(440);
		fireEvent.scroll(container);

		// Subsequent card growth resumes keeping bottom visible
		metrics.setScrollHeight(840);
		observer.trigger();
		expect(metrics.getScrollTop()).toBe(540);
	});

	test("does not jump to bottom while loadingOlder is active or when older history is prepended", () => {
		globalThis.ResizeObserver =
			FakeResizeObserver as unknown as typeof ResizeObserver;
		const initial = [makeMessage("m3"), makeMessage("m4")];
		const rendered = render(
			<MessageList
				messages={initial}
				stickToBottom
				hasOlderHistory
				loadingOlder={false}
				onLoadOlder={() => {}}
			/>,
		);
		const container = rendered.container.querySelector(
			'[data-slot="message-list"]',
		) as HTMLElement;
		const observer = FakeResizeObserver.instances[0]!;

		const metrics = attachScrollMetrics(container, {
			scrollHeight: 400,
			clientHeight: 300,
			scrollTop: 100,
		});
		fireEvent.scroll(container);

		// Enter loadingOlder state: ResizeObserver must not pull to bottom
		rendered.rerender(
			<MessageList
				messages={initial}
				stickToBottom
				hasOlderHistory
				loadingOlder
				onLoadOlder={() => {}}
			/>,
		);
		metrics.setScrollTop(0);
		fireEvent.scroll(container);
		metrics.setScrollHeight(460);
		observer.trigger();
		expect(metrics.getScrollTop()).toBe(0);

		// Prepend older messages: scrollTop shifts by grown height instead of jumping to bottom
		metrics.setScrollTop(20);
		fireEvent.scroll(container);
		metrics.setScrollHeight(700); // +240px prepended above
		rendered.rerender(
			<MessageList
				messages={[makeMessage("m1"), makeMessage("m2"), ...initial]}
				stickToBottom
				hasOlderHistory={false}
				loadingOlder={false}
				olderLoads={1}
				onLoadOlder={() => {}}
			/>,
		);
		expect(metrics.getScrollTop()).toBe(260);
	});

	test("does not observe resize when stickToBottom is false", () => {
		globalThis.ResizeObserver =
			FakeResizeObserver as unknown as typeof ResizeObserver;
		render(<MessageList messages={[makeMessage("m1")]} />);
		expect(FakeResizeObserver.instances).toHaveLength(0);
	});
});
