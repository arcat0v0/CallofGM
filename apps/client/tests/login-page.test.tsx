import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { type LoginResponse, loginHref } from "@cogm/shared";
import {
	createMemoryHistory,
	createRootRoute,
	createRoute,
	createRouter,
	RouterProvider,
} from "@tanstack/react-router";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { ApiError } from "../src/lib/api";
import { clientBuildInfo } from "../src/lib/build-info";
import * as identity from "../src/lib/identity";
import { Route } from "../src/routes/login";

afterEach(() => mock.restore());

async function renderLogin(returnTo?: string) {
	const root = createRootRoute();
	const login = createRoute({
		getParentRoute: () => root,
		path: "/login",
		validateSearch: Route.options.validateSearch,
		component: Route.options.component,
	});
	const destination = createRoute({
		getParentRoute: () => root,
		path: "$",
		component: () => null,
	});
	const router = createRouter({
		routeTree: root.addChildren([login, destination]),
		history: createMemoryHistory({ initialEntries: [loginHref(returnTo)] }),
	});
	const view = render(<RouterProvider router={router} />);
	const submit = await view.findByRole("button", { name: "登录" });
	const username = view.getByLabelText("用户名") as HTMLInputElement;
	const password = view.getByLabelText("密码") as HTMLInputElement;
	return { view, router, submit, username, password };
}

function typeInto(input: HTMLInputElement, value: string) {
	fireEvent.focusIn(input);
	fireEvent.input(input, { target: { value } });
	fireEvent.keyUp(input);
}

describe("Unified login", () => {
	test("shows one named form with the shared account hint, return link and version", async () => {
		const { view } = await renderLogin();
		expect(view.getByRole("heading", { level: 1, name: "登录" })).toBeTruthy();
		const form = view.getByRole("form", { name: "登录" });
		expect(form.textContent).toContain("人物提交链接注册");
		expect(view.getByText("回到你的舞台")).toBeTruthy();
		expect(
			view.getByRole("link", { name: "返回入口" }).getAttribute("href"),
		).toBe("/");
		expect(
			view.getByRole("button", { name: `v${clientBuildInfo.version}` }),
		).toBeTruthy();
	});

	test("keeps both fields required and can reveal and hide a password without submitting", async () => {
		const login = spyOn(identity, "loginAccount").mockRejectedValue(
			new Error("Unexpected submit"),
		);
		const { view, username, password, submit } = await renderLogin();
		const nightlight = view.container.querySelector("[data-pose]");
		expect(nightlight?.getAttribute("aria-hidden")).toBe("true");
		expect(username.autocomplete).toBe("username");
		expect(password.autocomplete).toBe("current-password");
		expect(password.type).toBe("password");
		typeInto(username, "林夏");
		expect(nightlight?.getAttribute("data-pose")).toBe("follow");
		expect(submit.hasAttribute("disabled")).toBe(true);
		typeInto(username, "  ");
		typeInto(password, "password");
		expect(submit.hasAttribute("disabled")).toBe(true);
		typeInto(username, "林夏");
		expect(submit.hasAttribute("disabled")).toBe(false);
		fireEvent.focusIn(password);
		expect(nightlight?.getAttribute("data-pose")).toBe("cover");
		fireEvent.click(view.getByRole("button", { name: "显示密码" }));
		expect(password.type).toBe("text");
		expect(nightlight?.getAttribute("data-pose")).toBe("peek");
		fireEvent.click(view.getByRole("button", { name: "隐藏密码" }));
		expect(password.type).toBe("password");
		expect(password.value).toBe("password");
		expect(login).not.toHaveBeenCalled();
	});

	test("blocks duplicate submissions, announces a 401 and clears it on correction", async () => {
		const request = Promise.withResolvers<LoginResponse>();
		const login = spyOn(identity, "loginAccount").mockReturnValue(
			request.promise,
		);
		const { view, username, password, submit } = await renderLogin();
		typeInto(username, "  林夏  ");
		typeInto(password, " secret ");
		fireEvent.click(submit);
		expect(
			view.getByRole("button", { name: "登录中…" }).hasAttribute("disabled"),
		).toBe(true);
		fireEvent.submit(view.getByRole("form", { name: "登录" }));
		expect(login).toHaveBeenCalledTimes(1);
		expect(login).toHaveBeenCalledWith("林夏", " secret ");
		request.reject(new ApiError(401, "INVALID_CREDENTIALS", "Unauthorized"));
		const message = await view.findByText("用户名或密码不正确");
		const alert = view.getByRole("alert");
		expect(alert.contains(message)).toBe(true);
		for (const input of [username, password]) {
			expect(input.getAttribute("aria-invalid")).toBe("true");
			expect(input.getAttribute("aria-describedby")).toBe(alert.id);
		}
		expect(submit.hasAttribute("disabled")).toBe(false);
		typeInto(password, "corrected");
		expect(view.queryByText("用户名或密码不正确")).toBeNull();
		expect(password.getAttribute("aria-invalid")).not.toBe("true");
	});

	for (const [role, returnTo, path] of [
		["admin", undefined, "/admin"],
		["gm", "/admin/users", "/gm"],
		["pl", "https://example.com/join/other", "/pl"],
		["pl", "/join/session-1", "/join/session-1"],
	] as const) {
		test(`routes ${role} to ${path} after login`, async () => {
			spyOn(identity, "loginAccount").mockResolvedValue({
				username: "林夏",
				userId: "user-1",
				role,
				expiresAt: Date.now() + 60_000,
			});
			const { router, username, password, submit } =
				await renderLogin(returnTo);
			typeInto(username, "林夏");
			typeInto(password, "password");
			fireEvent.click(submit);
			await waitFor(() => expect(router.state.location.pathname).toBe(path));
		});
	}
});
