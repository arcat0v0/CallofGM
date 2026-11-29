import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { ContentPackReportDialog } from "../src/features/admin/content-pack-report-dialog";

afterEach(cleanup);

describe("ContentPackReportDialog", () => {
	test("shows counts, replaced version and warnings for an installed pack", () => {
		render(
			<ContentPackReportDialog
				onClose={() => undefined}
				view={{
					kind: "installed",
					report: {
						packId: "handbook",
						name: "手册",
						version: "1.1.0",
						replacedVersion: "1.0.0",
						entryCount: 12,
						countsByType: { reference: 10, monster: 2 },
						assetCount: 3,
						warnings: ["有 1 个资源文件未被任何条目引用，已忽略"],
					},
				}}
			/>,
		);
		const dialog = within(document.body).getByRole("dialog");
		expect(within(dialog).getByText("安装完成")).toBeTruthy();
		expect(within(dialog).getByText("reference · 10")).toBeTruthy();
		expect(within(dialog).getByText("monster · 2")).toBeTruthy();
		expect(within(dialog).getByText("3 个图片")).toBeTruthy();
		expect(within(dialog).getByText("替换了 v1.0.0")).toBeTruthy();
		expect(within(dialog).getByText(/未被任何条目引用/)).toBeTruthy();
	});

	test("lists every failing entry when the pack is rejected as a whole", () => {
		render(
			<ContentPackReportDialog
				onClose={() => undefined}
				view={{
					kind: "rejected",
					message: "内容包有 3 处未通过校验，已整包拒绝",
					report: {
						totalFailures: 3,
						failures: [
							{
								entryId: "bad",
								type: "reference",
								line: 2,
								issues: ["summary: Invalid input"],
							},
							{ entryId: null, type: null, line: 5, issues: ["第 5 行不是有效 JSON"] },
						],
					},
				}}
			/>,
		);
		const dialog = within(document.body).getByRole("dialog");
		expect(within(dialog).getByText("安装失败，内容包已被整包拒绝")).toBeTruthy();
		const items = within(within(dialog).getByRole("list")).getAllByRole("listitem");
		expect(items).toHaveLength(3);
		expect(items[0]?.textContent).toContain("bad · reference · 第 2 行");
		expect(items[0]?.textContent).toContain("summary: Invalid input");
		expect(items[1]?.textContent).toContain("（无法识别的条目）");
		expect(items[2]?.textContent).toContain("另有 1 处失败未列出");
	});
});
