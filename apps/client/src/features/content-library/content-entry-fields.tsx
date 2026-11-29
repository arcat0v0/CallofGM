import { t } from "@/i18n";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function Scalar({ value }: { value: string | number | boolean | null }) {
	if (typeof value === "boolean")
		return <span>{value ? t("contentLibrary.yes") : t("contentLibrary.no")}</span>;
	if (value === null) return <span className="text-foreground-tertiary">—</span>;
	return <span className="whitespace-pre-line break-words">{String(value)}</span>;
}

function FieldValue({ value }: { value: unknown }) {
	if (Array.isArray(value)) {
		return value.length === 0 ? (
			<span className="text-foreground-tertiary">—</span>
		) : (
			<ul className="flex flex-col gap-1">
				{value.map((item, index) => (
					// 内容条目是静态数据，按位置标识即可
					// biome-ignore lint/suspicious/noArrayIndexKey: static content
					<li key={index}>
						<FieldValue value={item} />
					</li>
				))}
			</ul>
		);
	}
	if (isRecord(value)) return <FieldTable data={value} nested />;
	return <Scalar value={(value ?? null) as string | number | boolean | null} />;
}

function FieldTable({
	data,
	nested = false,
}: {
	data: Record<string, unknown>;
	nested?: boolean;
}) {
	const entries = Object.entries(data);
	if (entries.length === 0) return null;
	return (
		<dl
			className={
				nested
					? "border-md-outline-variant/50 flex flex-col gap-2 border-l-2 pl-3"
					: "flex flex-col gap-3"
			}
		>
			{entries.map(([key, value]) => (
				<div key={key} className="flex min-w-0 flex-col gap-0.5">
					<dt className="text-md-on-surface-variant text-label-medium">{key}</dt>
					<dd className="text-md-on-surface text-body-medium">
						<FieldValue value={value} />
					</dd>
				</div>
			))}
		</dl>
	);
}

/** 内容条目详情的默认实现：把条目 data 渲染为字段表；规则可用 contentEntryView 替换 */
export function ContentEntryFields({ data }: { data: unknown }) {
	if (!isRecord(data)) {
		return (
			<div className="text-body-medium">
				<FieldValue value={data} />
			</div>
		);
	}
	return <FieldTable data={data} />;
}
