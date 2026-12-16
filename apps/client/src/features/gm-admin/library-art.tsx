import { useState } from "react";
import { cn } from "@/lib/utils";

const skies = [
	"text-seat-coral",
	"text-seat-lavender",
	"text-seat-teal",
	"text-seat-sky",
];

/** 封面缺失时用同一座夜灯的不同天色标识模组。整个图形是装饰，不写入素材库。 */
function Island({ seed }: { seed: string }) {
	let hash = 0;
	for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
	const color = skies[hash % skies.length];

	return (
		<svg
			viewBox="0 0 480 220"
			preserveAspectRatio="xMidYMid slice"
			className={cn("size-full bg-nightlight-ink fill-current", color)}
			aria-hidden="true"
		>
			<path d="M0 0h480v220H0z" opacity=".49" />
			<circle cx="285" cy="147" r="193" opacity=".13" />
			<circle cx="285" cy="147" r="139" opacity=".26" />
			<circle cx="285" cy="147" r="92" opacity=".36" />
			<g className="fill-nightlight-cream">
				<path d="M197 50a24 24 0 1 0 23 32 22 22 0 0 1-23-32" />
				<path d="M226 47q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9M358 46q1 12 12 13-11 1-12 13-1-12-12-13 11-1 12-13M151 74q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8" />
				<circle cx="90" cy="42" r="2" />
				<circle cx="238" cy="94" r="1.8" />
				<circle cx="351" cy="78" r="2" />
				<circle cx="154" cy="54" r="1.5" />
				<circle cx="334" cy="31" r="1.5" />
			</g>
			<path
				className="fill-nightlight-cream/25"
				d="M297 72 55 91 47 135 297 80Z"
			/>
			<g className="fill-nightlight-ink">
				<path
					opacity=".25"
					d="M0 119Q50 64 113 109T225 127T328 108T480 62V220H0Z"
				/>
				<path
					opacity=".35"
					d="M0 96Q72 101 136 135L181 150H0ZM480 75Q405 83 383 111T275 150H480Z"
				/>
			</g>
			<path d="M0 149H480V220H0Z" opacity=".5" />
			<path
				className="fill-nightlight-cream/60"
				d="M142 155h91l-15 2h-76Zm44 7h28l-5 3h-30Zm-50 11h42l-8 2h-41Zm-19 21h37l-6 2h-37Zm10-10h38l-14 3h-34Z"
			/>
			<g className="fill-nightlight-ink">
				<path d="m276 143 8-57h22l8 57zM278 69l17-13 17 13zM280 69h30v18h-30zM275 84h40v5h-40z" />
				<path
					d="M295 57v-8"
					stroke="currentColor"
					className="stroke-nightlight-ink"
					strokeWidth="3"
				/>
				<path className="fill-seat-honey" d="M283 71h24v11h-24z" />
				<path
					className="fill-nightlight-cream"
					d="M290 71h10v11h-10zM284 89h18l5 51h-29z"
				/>
				<path className="fill-seat-coral" d="M282 103l21-8 1 11-24 10z" />
				<path d="M287 135v-9a4 4 0 0 1 8 0v9Z M319 114l14-12 13 12v21h-27Z" />
				<path className="fill-seat-honey" d="M324 117h4v6h-4Zm9 0h4v6h-4Z" />
				<path d="M480 107Q423 123 390 119T311 130Q263 119 231 159L179 180 226 182 146 220H480Z" />
				<path d="M128 147 128 124 109 146ZM132 133v14h12ZM105 150h44l-8 7h-30Z" />
			</g>
			<path
				d="M480 145Q418 141 393 151T303 163Q278 162 263 178L237 190 280 189 231 220H480Z"
				opacity=".36"
			/>
			<path
				className="fill-nightlight-ink"
				d="M480 165Q448 176 395 171T312 197L273 220H480Z"
			/>
		</svg>
	);
}

export function ModuleCover({
	src,
	seed,
	className,
	alt = "",
}: {
	src?: string | null;
	seed: string;
	className?: string;
	alt?: string;
}) {
	const [failed, setFailed] = useState<string>();
	return (
		<div className={cn("size-full overflow-hidden", className)}>
			{src && src !== failed ? (
				<img
					src={src}
					alt={alt}
					loading="lazy"
					decoding="async"
					className="size-full object-cover"
					onError={() => setFailed(src)}
				/>
			) : (
				<Island seed={seed} />
			)}
		</div>
	);
}
