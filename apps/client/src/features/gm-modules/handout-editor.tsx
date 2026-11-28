import { Bold, Code, Heading2, List, Quote } from "lucide-react";
import { useRef, useState } from "react";
import { HandoutMarkdown } from "@/components/shared/handout-markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";

const formatting = [
	{ label: "markdown.heading", icon: Heading2, before: "## ", after: "" },
	{ label: "markdown.bold", icon: Bold, before: "**", after: "**" },
	{ label: "markdown.list", icon: List, before: "- ", after: "" },
	{ label: "markdown.quote", icon: Quote, before: "> ", after: "" },
	{ label: "markdown.code", icon: Code, before: "`", after: "`" },
] as const;

export function HandoutEditor({
	value,
	onChange,
}: {
	value: string;
	onChange: (value: string) => void;
}) {
	const [preview, setPreview] = useState(false);
	const editor = useRef<HTMLTextAreaElement>(null);

	function format(before: string, after: string) {
		const input = editor.current;
		if (!input) return;
		const { selectionStart: start, selectionEnd: end } = input;
		const prefix =
			!after && start > 0 && value[start - 1] !== "\n" ? "\n" + before : before;
		onChange(
			value.slice(0, start) +
				prefix +
				value.slice(start, end) +
				after +
				value.slice(end),
		);
		requestAnimationFrame(() => {
			input.focus();
			input.setSelectionRange(start + prefix.length, end + prefix.length);
		});
	}

	return (
		<div className="border-md-outline-variant rounded-xl border">
			<div className="border-md-outline-variant flex flex-wrap items-center gap-1 border-b p-1">
				{!preview &&
					formatting.map(({ label, icon: Icon, before, after }) => (
						<Button
							key={label}
							type="button"
							size="icon-sm"
							variant="ghost"
							aria-label={t(label)}
							title={t(label)}
							onClick={() => format(before, after)}
						>
							<Icon />
						</Button>
					))}
				<Button
					type="button"
					className="ml-auto"
					size="sm"
					variant={preview ? "tonal" : "ghost"}
					aria-pressed={preview}
					onClick={() => setPreview(!preview)}
				>
					{t(preview ? "markdown.edit" : "markdown.preview")}
				</Button>
			</div>
			{preview ? (
				<HandoutMarkdown
					className="min-h-36 p-3 text-body-medium"
					content={value}
				/>
			) : (
				<Textarea
					ref={editor}
					id="handout-editor-content"
					value={value}
					rows={6}
					className="rounded-t-none border-0 font-mono"
					onChange={(event) => onChange(event.target.value)}
					placeholder={t("gm.module.handoutContentPlaceholder")}
				/>
			)}
		</div>
	);
}
