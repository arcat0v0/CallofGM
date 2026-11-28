import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

export function HandoutMarkdown({
	content,
	className,
}: {
	content: string;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"min-w-0 break-words text-md-on-surface-variant select-text",
				"[&>*+*]:mt-3 [&_p]:whitespace-pre-line [&_h1]:text-title-large [&_h2]:text-title-medium-emph [&_h3]:font-semibold",
				"[&_a]:text-md-primary [&_a]:underline [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_li+li]:mt-1",
				"[&_blockquote]:border-md-outline-variant [&_blockquote]:border-l-2 [&_blockquote]:pl-3",
				"[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-md-surface-container-high [&_pre]:p-3",
				"[&_code]:font-mono [&_code]:text-[.88em] [&_th]:text-left [&_th]:font-semibold [&_td]:border-t [&_td]:border-md-outline-variant [&_td]:p-2 [&_th]:p-2",
				className,
			)}
		>
			<Markdown
				remarkPlugins={[remarkGfm]}
				skipHtml
				components={{
					a: ({ node: _node, ...props }) => (
						<a {...props} target="_blank" rel="noopener noreferrer" />
					),
					img: ({ alt }) => alt || null,
					table: ({ node: _node, ...props }) => (
						<div className="max-w-full overflow-x-auto">
							<table {...props} />
						</div>
					),
				}}
			>
				{content}
			</Markdown>
		</div>
	);
}
