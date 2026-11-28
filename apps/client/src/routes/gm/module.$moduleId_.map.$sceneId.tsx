import { createFileRoute } from "@tanstack/react-router";
import { AdminLayout } from "@/features/gm-admin/admin-layout";
import { MapTemplateEditor } from "@/features/gm-modules/map-editor/map-template-editor";
import {
	type BackSearch,
	GM_BACK_PREFIXES,
	parseBackSearch,
} from "@/lib/back-navigation";
import { requireGmAuth } from "@/lib/identity";

export const Route = createFileRoute("/gm/module/$moduleId_/map/$sceneId")({
	validateSearch: (search: Record<string, unknown>): BackSearch =>
		parseBackSearch(search, GM_BACK_PREFIXES),
	beforeLoad: requireGmAuth,
	component: ModuleMapEditorRoute,
});

function ModuleMapEditorRoute() {
	const { moduleId, sceneId } = Route.useParams();
	const { from } = Route.useSearch();
	return (
		<AdminLayout bleed>
			<MapTemplateEditor moduleId={moduleId} sceneId={sceneId} from={from} />
		</AdminLayout>
	);
}
