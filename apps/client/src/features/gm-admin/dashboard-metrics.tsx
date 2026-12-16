import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";

const shapes = {
	sessions:
		"M0 76C0 34 49 0 110 0S220 34 220 76V160Q220 170 210 170H10Q0 170 0 160Z",
	active:
		"M64 26C81 -9 139 -9 156 26C205 8 237 55 207 87C237 122 206 163 155 148C135 178 86 179 65 148C18 166 -19 123 12 87C-16 54 15 9 64 26Z",
	modules:
		"M2 70C35 -23 185 -23 218 70Q222 80 216 87L150 166Q145 172 138 169Q111 159 82 169Q75 172 70 166L4 87Q-2 80 2 70Z",
	characters:
		"M8 62C-13 17 34 -14 76 8Q111 27 144 8C189 -14 232 17 213 61Q202 82 214 103C236 145 198 177 162 162Q140 153 123 165Q108 175 88 163Q72 151 47 164C12 181 -13 141 6 103Q16 83 8 62Z",
};

const decorations = {
	sessions: (
		<g transform="translate(152 59) rotate(-33)">
			<rect x="-23" y="-23" width="46" height="46" rx="8" />
			<g fill="var(--counter-fill)">
				<circle cx="-12" cy="-12" r="4.5" />
				<circle cx="12" cy="-12" r="4.5" />
				<circle r="4.5" />
				<circle cx="-12" cy="12" r="4.5" />
				<circle cx="12" cy="12" r="4.5" />
			</g>
		</g>
	),
	active: (
		<>
			<path d="M176 32Q178 46 192 48Q178 50 176 64Q174 50 160 48Q174 46 176 32ZM105 59Q106 67 114 68Q106 69 105 77Q104 69 96 68Q104 67 105 59ZM113 45L117 49L113 53L109 49Z" />
			<path
				d="M118 63Q134 51 155 49"
				fill="none"
				stroke="currentColor"
				strokeWidth="3.5"
				strokeLinecap="round"
			/>
		</>
	),
	modules: (
		<path
			d="M119 19Q172 25 196 69M130 42Q153 47 166 64"
			fill="none"
			stroke="currentColor"
			strokeWidth="7.5"
			strokeLinecap="round"
		/>
	),
	characters: (
		<path d="M166 28A20 20 0 1 0 188 51A18 18 0 0 1 166 28ZM184 21Q185 29 193 30Q185 31 184 39Q183 31 175 30Q183 29 184 21ZM134 42Q135 51 144 52Q135 53 134 62Q133 53 124 52Q133 51 134 42Z" />
	),
};

export function DashboardMetrics({
	sessions,
	active,
	modules,
	characters,
}: {
	sessions: number;
	active: number;
	modules: number;
	characters: number | undefined;
}) {
	const counters = [
		["sessions", sessions, t("gm.dashboard.allSessions")],
		["active", active, t("gm.dashboard.liveSessions")],
		["modules", modules, t("gm.dashboard.modules"), "/gm/modules"],
		["characters", characters, t("gm.dashboard.characters"), "/gm/characters"],
	] as const;
	return (
		<dl className="gm-counters grid min-w-0">
			{counters.map(([key, count, label, to]) => (
				<div
					key={key}
					data-counter={key}
					className="relative min-w-0 text-metric-value"
				>
					<svg
						aria-hidden
						viewBox="0 0 220 170"
						preserveAspectRatio="none"
						className="pointer-events-none absolute inset-0 size-full overflow-visible fill-current"
					>
						<path
							d={shapes[key]}
							className="gm-counter-shape motion-safe:transition-colors motion-safe:duration-150"
							vectorEffect="non-scaling-stroke"
							strokeLinejoin="round"
						/>
						<g
							opacity={key === "sessions" ? 0.6 : 0.85}
							transform={
								(count ?? 0) >= 100 ? "translate(56 -3) scale(.72)" : undefined
							}
						>
							{decorations[key]}
						</g>
					</svg>
					<dt className="absolute inset-0 text-label-large-emph @min-[66rem]/dashboard:text-title-medium-emph">
						{to ? (
							<Link to={to} className="group absolute inset-0 outline-none">
								<span className="absolute top-[57%] left-[22%] flex items-center gap-0.5">
									{label}
									<ArrowUpRight
										aria-hidden
										className="size-4 motion-safe:transition-transform motion-safe:duration-150 motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
									/>
								</span>
							</Link>
						) : (
							<span className="absolute top-[57%] left-[22%]">{label}</span>
						)}
					</dt>
					<dd
						className={cn(
							"pointer-events-none absolute bottom-[43%] left-[21%] tabular-nums",
							(count ?? 0) >= 1000
								? "text-title-large-emph @min-[66rem]/dashboard:text-headline-small-emph"
								: "text-headline-medium-emph @min-[60rem]/dashboard:text-display-small-emph @min-[69rem]/dashboard:text-display-medium-emph",
						)}
					>
						{count ?? "—"}
					</dd>
				</div>
			))}
		</dl>
	);
}
