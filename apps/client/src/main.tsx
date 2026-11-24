import { createRouter, RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { routeTree } from "./routeTree.gen";
import "./styles/globals.css";
import "./themes/runtime/bootstrap";
import { startColorScheme } from "./stores/color-scheme-store";
import { installThemeSdk } from "./themes/runtime/sdk";

startColorScheme();

const router = createRouter({ routeTree });

installThemeSdk((to) => {
	void router.navigate({ to: to as never });
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Root element not found");

if (!rootElement.innerHTML) {
	const root = createRoot(rootElement);
	root.render(
		<StrictMode>
			<RouterProvider router={router} />
		</StrictMode>,
	);
}
