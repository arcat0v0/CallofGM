import type {
	GmCharacterLibraryResponse,
	ModuleDto,
	ModuleSummaryDto,
	RuleMetadata,
	SessionDto,
	SessionStatus,
} from "@cogm/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, fetchAllPages } from "@/lib/api";

export type DashboardModule = ModuleDto & { summary?: ModuleSummaryDto };
export type DashboardSession = {
	session: SessionDto;
	module?: DashboardModule;
};

const statusOrder: Record<SessionStatus, number> = {
	active: 0,
	preparing: 1,
	waiting: 2,
	ended: 3,
};

export async function loadDashboard(signal: AbortSignal) {
	const [sessions, modules, summaries] = await Promise.all([
		fetchAllPages<SessionDto>("/gm/sessions", { signal }),
		fetchAllPages<ModuleDto>("/gm/modules", { signal }),
		api<ModuleSummaryDto[]>("/gm/modules/summaries", { signal }),
	]);
	const summaryById = new Map(summaries.map((item) => [item.moduleId, item]));
	const library = modules.map((module) => ({
		...module,
		summary: summaryById.get(module.id),
	}));
	const moduleById = new Map(library.map((module) => [module.id, module]));
	return {
		modules: library.sort(
			(a, b) =>
				(b.summary?.updatedAt ?? b.createdAt) -
				(a.summary?.updatedAt ?? a.createdAt),
		),
		sessions: sessions
			.sort(
				(a, b) =>
					statusOrder[a.status] - statusOrder[b.status] ||
					b.createdAt - a.createdAt,
			)
			.map((session) => ({
				session,
				module: moduleById.get(session.moduleId),
			})),
	};
}

export function searchSessions(items: DashboardSession[], query: string) {
	const term = query.trim().toLowerCase();
	if (!term) return items;
	return items.filter(
		({ session, module }) =>
			session.name?.toLowerCase().includes(term) ||
			module?.name.toLowerCase().includes(term) ||
			`#${session.id.toLowerCase()}`.includes(term),
	);
}

const previewSize = 8;

export async function loadCharacterPreview(signal: AbortSignal) {
	const [firstRule] = await api<RuleMetadata[]>("/rules", { signal });
	if (!firstRule) return { total: 0, items: [] };
	function page(ruleId: string) {
		const query = new URLSearchParams({
			ruleId,
			sort: "updated",
			limit: String(previewSize),
		});
		return api<GmCharacterLibraryResponse>(`/gm/characters/library?${query}`, {
			signal,
		});
	}
	// 首次查询返回跨规则人数。只为有人物的其他规则加载一页轻量预览。
	const first = await page(firstRule.id);
	const others = first.facets.rules.filter(
		({ ruleId, count }) => count > 0 && ruleId !== firstRule.id,
	);
	const pages = [
		first,
		...(await Promise.all(others.map(({ ruleId }) => page(ruleId)))),
	];
	return {
		total: pages.reduce((sum, item) => sum + item.total, 0),
		items: pages
			.flatMap((item) => item.items)
			.sort((a, b) => b.updatedAt - a.updatedAt)
			.slice(0, previewSize),
	};
}

// 团与人物预览独立加载。人物库出错时仍可进入控制台。
export function useDashboardData<T>(load: (signal: AbortSignal) => Promise<T>) {
	const [data, setData] = useState<T>();
	const [error, setError] = useState<unknown>(null);
	const request = useRef<AbortController | null>(null);

	const reload = useCallback(() => {
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setError(null);
		void load(controller.signal)
			.then((result) => {
				if (!controller.signal.aborted) setData(result);
			})
			.catch((cause) => {
				if (!controller.signal.aborted) setError(cause);
			});
	}, [load]);

	useEffect(() => {
		reload();
		return () => request.current?.abort();
	}, [reload]);

	return { data, error, reload };
}
