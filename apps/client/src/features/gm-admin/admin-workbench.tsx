import type { ReactNode } from "react";
import { AdminLayout } from "./admin-layout";

export function AdminWorkbench({ children }: { children: ReactNode }) {
	return (
		<AdminLayout bleed>
			<div className="mx-auto min-h-full w-full max-w-screen-2xl min-w-0 bg-md-surface p-4 max-md:pt-1 lg:p-5">
				{children}
			</div>
		</AdminLayout>
	);
}

/** 团管理和模组库共用搜索栏。窄屏下搜索独占第二行。 */
export function AdminLibraryHeader({
	title,
	search,
	actions,
}: {
	title: string;
	search: ReactNode;
	actions: ReactNode;
}) {
	return (
		<header className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-3 max-md:gap-2 lg:grid-cols-[max-content_minmax(0,1fr)_max-content] lg:gap-5 xl:grid-cols-[minmax(max-content,1fr)_minmax(0,40%)_minmax(max-content,1fr)]">
			<h1 className="text-headline-small-emph text-md-on-surface lg:pl-1 xl:text-headline-medium-emph">
				{title}
			</h1>
			<div className="col-span-full row-start-2 min-w-0 lg:col-span-1 lg:row-auto [&_[data-slot=input-group]]:h-11 [&_[data-slot=input-group]]:rounded-full [&_[data-slot=input-group]]:bg-md-surface-container-high [&_[data-slot=input-group]:not(:focus-within,:hover)]:border-transparent [&_[data-slot=input-group-addon]_svg]:size-5 [&_input]:max-lg:text-body-large">
				{search}
			</div>
			<div className="flex min-w-0 flex-wrap items-center justify-end gap-2 lg:gap-3 [&_button]:min-h-11">
				{actions}
			</div>
		</header>
	);
}

export function AdminWorkbenchHeader({
	title,
	description,
	actions,
}: {
	title: string;
	description?: string;
	actions?: ReactNode;
}) {
	return (
		<header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-1 pt-1">
			<div className="flex min-w-0 flex-col gap-0.5">
				<h1 className="text-headline-small-emph text-md-on-surface">{title}</h1>
				{description ? (
					<p className="text-pretty text-body-medium text-md-on-surface-variant">
						{description}
					</p>
				) : null}
			</div>
			{actions ? (
				<div className="flex flex-wrap items-center gap-2">{actions}</div>
			) : null}
		</header>
	);
}

export function AdminLedger({ children }: { children: ReactNode }) {
	return (
		<div className="min-w-0 [&>[data-slot=table-container]]:rounded-lg-inc [&>[data-slot=table-container]]:p-0 [&_th]:h-8 [&_th]:bg-md-surface-container [&_th]:text-md-on-surface [&_th]:border-b [&_th]:border-md-outline-variant/60 [&_th]:text-label-medium [&_td]:border-md-outline-variant/35 [&_td]:bg-transparent [&_td]:py-2 [&_tbody_tr:hover]:bg-md-surface-container [&_tbody_tr:focus-within]:bg-md-surface-container motion-reduce:[&_tr]:transition-none">
			{children}
		</div>
	);
}
