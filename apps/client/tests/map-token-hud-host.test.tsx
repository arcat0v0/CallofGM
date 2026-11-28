import { afterEach, expect, test } from "bun:test";
import { defaultMapConfig, TokenData } from "@cogm/shared";
import { act, cleanup, render } from "@testing-library/react";
import { TypedEmitter } from "../src/features/map/engine/emitter";
import type { MapEngineEvents } from "../src/features/map/engine/map-engine";
import { TokenHudHost } from "../src/features/map/hud/token-hud-host";
import { MapSessionProvider, type MapSession } from "../src/features/map/map-session";
import { createScenePermissions } from "../src/features/map/store/scene-doc-store";

afterEach(cleanup);

test("切换地图工具时收起 token HUD，回到选择工具后保留原选择", () => {
	const events = new TypedEmitter<MapEngineEvents>();
	const token = { ...TokenData.parse({ x: 100, y: 100 }), id: "token" };
	const session = {
		engine: {
			events,
			toolMode: "select",
			config: defaultMapConfig(),
			getSelection: () => [token.id],
			getTargets: () => [],
			viewInfo: () => ({
				screen: { width: 800, height: 600 },
				view: { center: { x: 0, y: 0 }, scale: 1 },
			}),
		},
		store: {
			getDoc: () => token,
			getDocs: () => [token],
			subscribe: () => () => {},
			permissions: createScenePermissions(
				{ isGm: true, userId: "gm", seatRole: null, characterId: null },
				{ allowPlayerDrawings: true },
			),
		},
		host: { getRuleId: () => null },
	} as unknown as MapSession;

	const view = render(
		<MapSessionProvider value={session}>
			<TokenHudHost />
		</MapSessionProvider>,
	);
	expect(view.getByLabelText("Token 属性")).toBeTruthy();
	act(() => events.emit("tool", { mode: "ruler" }));
	expect(view.queryByLabelText("Token 属性")).toBeNull();
	act(() => events.emit("tool", { mode: "select" }));
	expect(view.getByLabelText("Token 属性")).toBeTruthy();
});
