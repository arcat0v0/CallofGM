import { describe, expect, test } from "bun:test";
import { holderColor, type MapPoint } from "@cogm/shared";
import {
	activePings,
	CURSOR_NAME_MAX,
	CURSOR_STALE_MS,
	CursorReporter,
	cursorLabel,
	MAX_VISIBLE_CURSORS,
	ownHolderKey,
	ownPingColor,
	PING_ANIMATION_MS,
	PING_MIN_INTERVAL_MS,
	PingLimiter,
	pingProgress,
	resolvePingStyle,
	shouldPull,
	visibleCursors,
} from "../src/features/map/presence/ping-model";
import {
	applyMapTempMessage,
	emptyMapSceneState,
	MAP_TEMP_TTL_MS,
	type MapSceneState,
	pruneTempState,
	type TempCursor,
	type TempPing,
} from "../src/features/map/store/map-state";
import { createTrailingThrottle } from "../src/features/map/store/scene-doc-store";
import { MapConfig } from "@cogm/shared";

const SCENE = "scene-1";

function stateWithScene(): MapSceneState {
	return {
		...emptyMapSceneState(),
		mapScene: { id: SCENE, name: "地图", config: MapConfig.parse({}) },
	};
}

function peer(holderKey: string, isGm = false) {
	return { holderKey, name: holderKey, isGm, color: holderColor(holderKey) };
}

function ping(overrides: Partial<TempPing> = {}): TempPing {
	return {
		...peer("user:a"),
		id: "user:a:1000",
		position: { x: 0, y: 0 },
		style: "ping",
		createdAt: 1000,
		...overrides,
	};
}

function cursor(key: string, updatedAt: number, name = key): TempCursor {
	return { ...peer(key), name, position: { x: 1, y: 2 }, updatedAt };
}

describe("ping 发送限频与样式", () => {
	test("最小间隔内的连点只发第一次，过了间隔可再发", () => {
		const limiter = new PingLimiter();
		expect(limiter.tryFire(1000)).toBe(true);
		expect(limiter.tryFire(1000 + PING_MIN_INTERVAL_MS - 1)).toBe(false);
		expect(limiter.tryFire(1000 + PING_MIN_INTERVAL_MS)).toBe(true);
		limiter.reset();
		expect(limiter.tryFire(1000 + PING_MIN_INTERVAL_MS)).toBe(true);
	});

	test("样式：Shift 对 GM 是拉视角、对玩家是强调；玩家选 pull 退回普通", () => {
		expect(resolvePingStyle("ping", { shiftKey: false }, false)).toBe("ping");
		expect(resolvePingStyle("alert", { shiftKey: false }, false)).toBe("alert");
		expect(resolvePingStyle("pull", { shiftKey: false }, false)).toBe("ping");
		expect(resolvePingStyle("pull", { shiftKey: false }, true)).toBe("pull");
		expect(resolvePingStyle("ping", { shiftKey: true }, true)).toBe("pull");
		expect(resolvePingStyle("ping", { shiftKey: true }, false)).toBe("alert");
	});

	test("自己的 ping 颜色与别人看到的一致（同源 holderColor）", () => {
		const key = ownHolderKey({ isGm: false, holderKind: "user", holderId: "u1" }, null);
		expect(key).toBe("user:u1");
		expect(ownPingColor(key, "fallback")).toBe(holderColor("user:u1"));
		expect(ownHolderKey({ isGm: false, holderKind: "anonymous", holderId: "p1" }, null)).toBe("player:p1");
		expect(ownHolderKey({ isGm: true, holderKind: null, holderId: null }, "gm1")).toBe("gm:gm1");
		expect(ownHolderKey({ isGm: true, holderKind: null, holderId: null }, null)).toBeNull();
		expect(ownHolderKey({ isGm: false, holderKind: null, holderId: null }, null)).toBeNull();
		expect(ownPingColor(null, "fallback")).toBe("fallback");
	});
});

describe("ping 动画与拉视角", () => {
	test("进度随时间推进，播完后为 null", () => {
		const p = ping({ createdAt: 1000 });
		expect(pingProgress(p, 1000)).toBe(0);
		expect(pingProgress(p, 1000 + PING_ANIMATION_MS.ping / 2)).toBeCloseTo(0.5, 6);
		expect(pingProgress(p, 1000 + PING_ANIMATION_MS.ping)).toBeNull();
		// 时钟回拨
		expect(pingProgress(p, 500)).toBeNull();
	});

	test("activePings 去掉已播完的", () => {
		const fresh = ping({ id: "fresh", createdAt: 5000 });
		const old = ping({ id: "old", createdAt: 1000 });
		expect(activePings([old, fresh], 5100).map((p) => p.id)).toEqual(["fresh"]);
	});

	test("只有 GM 的 pull 会拉视角，且每条一次、过期不拉", () => {
		const handled = new Set<string>();
		const pull = ping({ style: "pull", isGm: true, id: "p1", createdAt: 1000 });
		expect(shouldPull(pull, handled, 1100)).toBe(true);
		handled.add("p1");
		expect(shouldPull(pull, handled, 1100)).toBe(false);
		// 玩家伪造的 pull 不生效
		expect(shouldPull(ping({ style: "pull", isGm: false }), new Set(), 1100)).toBe(false);
		// 普通 ping 不拉
		expect(shouldPull(ping({ style: "alert", isGm: true }), new Set(), 1100)).toBe(false);
		// 重连重放的旧 pull 不再生效
		expect(shouldPull(pull, new Set(), 1000 + PING_ANIMATION_MS.pull + 1)).toBe(false);
	});

	test("临时通道转发的 ping 按 TTL 过期并受数量上限约束", () => {
		let state = stateWithScene();
		const message = (style: "ping" | "alert" | "pull") => ({
			from: peer("user:a"),
			message: { type: "map:ping", sceneId: SCENE, position: { x: 5, y: 6 }, style },
		});
		state = applyMapTempMessage(state, message("ping"), 1000);
		state = applyMapTempMessage(state, message("pull"), 2000);
		expect(state.mapTemp.pings.map((p) => p.style)).toEqual(["ping", "pull"]);
		const pruned = pruneTempState(state.mapTemp, 1000 + MAP_TEMP_TTL_MS.ping + 1);
		expect(pruned.pings.map((p) => p.style)).toEqual(["pull"]);
		expect(pruneTempState(pruned, 2000)).toBe(pruned);
		// 其他场景的 ping 被丢弃
		const other = applyMapTempMessage(
			state,
			{ from: peer("user:a"), message: { type: "map:ping", sceneId: "other", position: { x: 0, y: 0 }, style: "ping" } },
			3000,
		);
		expect(other).toBe(state);
	});
});

describe("光标显示与上报", () => {
	test("光标过期后不显示，排除自己，数量有上限", () => {
		const cursors = {
			"user:a": cursor("user:a", 10_000),
			"user:b": cursor("user:b", 10_000 - CURSOR_STALE_MS - 1),
			"user:self": cursor("user:self", 10_000),
		};
		expect(visibleCursors(cursors, 10_000, "user:self").map((c) => c.holderKey)).toEqual(["user:a"]);
		const many: Record<string, TempCursor> = {};
		for (let index = 0; index < MAX_VISIBLE_CURSORS + 10; index += 1) {
			many[`user:${String(index).padStart(3, "0")}`] = cursor(`user:${String(index).padStart(3, "0")}`, 100);
		}
		expect(visibleCursors(many, 100)).toHaveLength(MAX_VISIBLE_CURSORS);
	});

	test("临时通道清理会移除过期光标", () => {
		let state = stateWithScene();
		state = applyMapTempMessage(
			state,
			{ from: peer("user:a"), message: { type: "map:cursor", sceneId: SCENE, position: { x: 1, y: 1 } } },
			1000,
		);
		expect(Object.keys(state.mapTemp.cursors)).toEqual(["user:a"]);
		expect(Object.keys(pruneTempState(state.mapTemp, 1000 + MAP_TEMP_TTL_MS.cursor + 1).cursors)).toEqual([]);
		// 光标离开画布（null）立即移除
		state = applyMapTempMessage(
			state,
			{ from: peer("user:a"), message: { type: "map:cursor", sceneId: SCENE, position: null } },
			1500,
		);
		expect(state.mapTemp.cursors).toEqual({});
	});

	test("名字过长时截断", () => {
		expect(cursorLabel("  短名  ")).toBe("短名");
		const long = "一二三四五六七八九十甲乙丙丁戊己庚辛";
		const label = cursorLabel(long);
		expect([...label]).toHaveLength(CURSOR_NAME_MAX);
		expect(label.endsWith("…")).toBe(true);
	});

	test("上报器：关闭时不发，位置未变不重复发，离开发一次 null", () => {
		const sent: Array<MapPoint | null> = [];
		let enabled = true;
		const reporter = new CursorReporter(
			(position) => sent.push(position),
			() => enabled,
		);
		reporter.update({ x: 10.4, y: 20.6 });
		reporter.update({ x: 10.2, y: 20.7 }); // 取整后相同
		reporter.update({ x: 30, y: 20.6 });
		expect(sent).toEqual([
			{ x: 10, y: 21 },
			{ x: 30, y: 21 },
		]);
		reporter.update(null);
		reporter.update(null);
		expect(sent.at(-1)).toBeNull();
		expect(sent).toHaveLength(3);

		enabled = false;
		reporter.update({ x: 1, y: 1 });
		expect(sent).toHaveLength(3);
		enabled = true;
		reporter.update({ x: 1, y: 1 });
		expect(sent).toHaveLength(4);
		reporter.leave();
		expect(sent).toHaveLength(5);
		reporter.leave();
		expect(sent).toHaveLength(5);
	});

	test("光标经临时通道节流：窗口内只保留最后一个值，窗口结束后补发", () => {
		const sent: string[] = [];
		let now = 0;
		const timers: Array<{ at: number; fn: () => void }> = [];
		const throttle = createTrailingThrottle<string>(
			100,
			(value) => sent.push(value),
			{
				now: () => now,
				setTimeout: (fn, ms) => {
					const timer = { at: now + ms, fn };
					timers.push(timer);
					return timer;
				},
				clearTimeout: (handle) => {
					const index = timers.indexOf(handle as (typeof timers)[number]);
					if (index >= 0) {
						timers.splice(index, 1);
					}
				},
			},
		);
		throttle.push("a");
		now = 30;
		throttle.push("b");
		now = 60;
		throttle.push("c");
		expect(sent).toEqual(["a"]);
		now = 100;
		for (const timer of timers.splice(0)) {
			timer.fn();
		}
		expect(sent).toEqual(["a", "c"]);
		// 离开画布：立即发送并取消待发
		now = 110;
		throttle.push("d");
		throttle.flush("end");
		expect(sent.at(-1)).toBe("end");
	});
});
