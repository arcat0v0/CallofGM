import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import {
	act,
	cleanup,
	fireEvent,
	render,
	waitFor,
} from "@testing-library/react";
import { GmAdminNav } from "../src/themes/default/slots/gm-admin-nav";
import { AccountMenu } from "../src/features/preferences/account-menu";
import { ColorSchemeControl } from "../src/features/preferences/color-scheme-control";
import { COLOR_SCHEME_KEY } from "../src/lib/storage";
import { useColorSchemeStore } from "../src/stores/color-scheme-store";
import { useIdentityStore } from "../src/stores/identity-store";

const calls: Array<{ method: string; body?: string }> = [];
const originalFetch = globalThis.fetch;

beforeEach(() => {
	localStorage.clear();
	calls.length = 0;
	useColorSchemeStore.setState({
		preference: "system",
		systemScheme: "light",
		themeLock: null,
		resolved: "light",
	});
	useIdentityStore.setState({
		account: { userId: "u1", username: "keeper", role: "gm" },
	});
	globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
		calls.push({
			method: init?.method ?? "GET",
			body: init?.body as string | undefined,
		});
		return new Response(JSON.stringify({ colorScheme: "dark" }), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	}) as unknown as typeof fetch;
});

afterEach(() => {
	cleanup();
	globalThis.fetch = originalFetch;
	useIdentityStore.setState({ account: null });
});

describe("ColorSchemeControl", () => {
	test("renders three modes with the stored preference selected", () => {
		const { getAllByRole, getByRole } = render(<ColorSchemeControl />);
		expect(getAllByRole("radio")).toHaveLength(3);
		expect(
			getByRole("radio", { name: "跟随系统" }).getAttribute("aria-checked"),
		).toBe("true");
		expect(
			getByRole("radio", { name: "浅色" }).getAttribute("aria-checked"),
		).toBe("false");
	});

	test("choosing a mode applies it locally and syncs it to the account", async () => {
		const { getByRole } = render(<ColorSchemeControl />);
		fireEvent.click(getByRole("radio", { name: "深色" }));
		expect(useColorSchemeStore.getState().preference).toBe("dark");
		expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe("dark");
		await waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]?.method).toBe("PUT");
		expect(JSON.parse(calls[0]?.body ?? "{}")).toEqual({ colorScheme: "dark" });
	});

	test("anonymous visitors only store the choice locally", async () => {
		useIdentityStore.setState({ account: null });
		const { getByRole } = render(<ColorSchemeControl />);
		fireEvent.click(getByRole("radio", { name: "浅色" }));
		expect(useColorSchemeStore.getState().preference).toBe("light");
		await Promise.resolve();
		expect(calls).toHaveLength(0);
	});

	test("a theme lock disables every option, selects the locked scheme and explains why", () => {
		useColorSchemeStore.setState({
			preference: "light",
			themeLock: "dark",
			resolved: "dark",
		});
		const { getAllByRole, getByRole, getByText } = render(
			<ColorSchemeControl />,
		);
		for (const radio of getAllByRole("radio")) {
			expect((radio as HTMLButtonElement).disabled).toBe(true);
		}
		expect(
			getByRole("radio", { name: "深色" }).getAttribute("aria-checked"),
		).toBe("true");
		expect(getByText("当前主题仅支持深色")).toBeTruthy();
		fireEvent.click(getByRole("radio", { name: "浅色" }));
		expect(useColorSchemeStore.getState().preference).toBe("light");
		expect(calls).toHaveLength(0);
	});

	test("a light-only theme explains the light lock", () => {
		useColorSchemeStore.setState({ themeLock: "light", resolved: "light" });
		const { getByText } = render(<ColorSchemeControl />);
		expect(getByText("当前主题仅支持浅色")).toBeTruthy();
	});
});

describe("AccountMenu", () => {
	test("opens a menu with the account and the color scheme control", async () => {
		const { getByRole, findByText, findByRole } = render(<AccountMenu />);
		await act(async () => {
			fireEvent.click(getByRole("button", { name: "账号" }));
		});
		expect(await findByText("keeper")).toBeTruthy();
		expect(await findByText("主持人")).toBeTruthy();
		expect(await findByRole("radiogroup", { name: "配色" })).toBeTruthy();
	});
});

describe("GM admin nav", () => {
	const nav = {
		items: [],
		onNavigate: () => undefined,
		onLogout: () => undefined,
	};

	function renderNav(accountMenu?: React.ReactNode) {
		const root = createRootRoute();
		const route = createRoute({
			getParentRoute: () => root,
			path: "/gm",
			component: () => <GmAdminNav {...nav} accountMenu={accountMenu} />,
		});
		const router = createRouter({
			routeTree: root.addChildren([route]),
			history: createMemoryHistory({ initialEntries: ["/gm"] }),
		});
		return render(<RouterProvider router={router} />);
	}

	test("shows the core account menu when the slot receives one", async () => {
		const { findAllByTestId } = renderNav(
			<span data-testid="account-menu">menu</span>,
		);
		expect(await findAllByTestId("account-menu")).toHaveLength(2);
	});

	test("falls back to the static avatar without one", async () => {
		const { queryAllByTestId, findAllByText } = renderNav();
		expect((await findAllByText("KP")).length).toBeGreaterThan(0);
		expect(queryAllByTestId("account-menu")).toHaveLength(0);
	});
});
