import type * as React from "react";

function Logo(props: Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src">) {
	return (
		<img
			src="/brand/cogm-logo.svg"
			alt="CoGM"
			width={256}
			height={256}
			{...props}
		/>
	);
}

export { Logo };
