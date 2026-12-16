import { useId } from "react";

type LoginNightlightProps = {
	focus: "username" | "password" | null;
	showPassword: boolean;
	error: boolean;
	pending: boolean;
	gaze: number;
};

// 以掌心为原点。右掌张开两指时，露出的是真正的眼睛。
const paw =
	"M-40 5C-40-32 40-32 40 5V8C40 25 15 25 15 8V4H13V10C13 28-13 28-13 10V4H-15V8C-15 25-40 25-40 8Z";
const partedPaw =
	"M-40 5C-40-32 40-32 40 5V8C40 25 15 25 15 8V4H13L16 10C18 26 4 28 2 11L-1-12Q-3-22-14-14L-23 13C-28 25-46 18-41 7Z";

function getPose({
	pending,
	error,
	focus,
	showPassword,
}: LoginNightlightProps) {
	if (pending) return "pending";
	if (error) return "error";
	if (focus === "username") return "follow";
	if (showPassword) return "peek";
	return focus === "password" ? "cover" : "idle";
}

export function LoginNightlight(props: LoginNightlightProps) {
	const clipId = useId();
	const pose = getPose(props);
	const eyeOffset = (Math.max(0, Math.min(props.gaze, 1)) - 0.5) * 38;

	return (
		<svg
			aria-hidden="true"
			focusable="false"
			className="login-nightlight"
			viewBox="0 0 606 164"
			data-pose={pose}
		>
			<g className="nightlight-sparks">
				<path
					className="fill-seat-honey"
					d="M52 96Q55 113 72 116Q55 119 52 136Q49 119 32 116Q49 113 52 96Z"
				/>
				<rect
					className="fill-seat-lavender"
					x="66"
					y="44"
					width="41"
					height="41"
					rx="9"
					transform="rotate(45 86.5 64.5)"
				/>
				<rect
					className="fill-seat-apricot"
					x="116"
					y="14"
					width="51"
					height="18"
					rx="9"
					transform="rotate(26 141.5 23)"
				/>
				<path
					className="fill-seat-mint"
					d="M512 18C517-2 543 7 542 31C541 65 515 84 486 79C466 76 465 56 481 51Q505 43 512 18Z"
				/>
				<rect
					className="fill-seat-apricot"
					x="488"
					y="114"
					width="37"
					height="14"
					rx="7"
					transform="rotate(-21 506.5 121)"
				/>
				<rect
					className="fill-seat-lavender"
					x="546"
					y="90"
					width="23"
					height="23"
					rx="5"
					transform="rotate(45 557.5 101.5)"
				/>
			</g>
			{/* 用面板顶边遮住下半张脸，双手则始终在面板前方。 */}
			<clipPath id={clipId}>
				<rect x="0" y="-48" width="606" height="212" />
			</clipPath>
			<g clipPath={`url(#${clipId})`}>
				<g className="nightlight-head">
					<path
						className="fill-nightlight-cream stroke-nightlight-ink"
						strokeWidth="3"
						d="M148 202C155 143 172 82 207 47C252 2 317-10 419 7C375 18 359 37 359 54C359 85 440 98 444 183L444 202Z"
					/>
					<g
						className="nightlight-gaze"
						style={{
							transform:
								pose === "follow"
									? `translate(${eyeOffset}px, 8px)`
									: undefined,
						}}
					>
						<g className="nightlight-eyes fill-nightlight-ink">
							<ellipse cx="259" cy="117" rx="18" ry="29" />
							<ellipse
								cx="336"
								cy="117"
								rx={pose === "peek" ? 10 : 18}
								ry="29"
							/>
						</g>
					</g>
				</g>
			</g>
			<g
				className="fill-nightlight-cream stroke-nightlight-ink"
				strokeWidth="4"
				strokeLinejoin="round"
			>
				<g transform="translate(139 161)">
					<path className="nightlight-paw" d={paw} />
				</g>
				<g transform="translate(466 161) scale(-1 1)">
					<path
						className="nightlight-paw nightlight-right"
						d={pose === "peek" ? partedPaw : paw}
					/>
				</g>
			</g>
		</svg>
	);
}
