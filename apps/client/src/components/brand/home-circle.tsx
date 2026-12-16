import type { CSSProperties } from "react";

// 路径沿用横版画布。窄屏只重排八个座位，保留两侧有意出画的弧线。
const seats = [
	{
		fill: "fill-seat-apricot",
		mobile: "translate(39px, 395px) scale(.86, 1.05) translate(-311px, -140px)",
		d: "M314 255C340 194 425 131 506 141C538 144 553 163 538 191L480 302Q470 321 447 319Q420 318 334 297Q304 289 314 255Z",
	},
	{
		fill: "fill-seat-teal",
		mobile: "translate(253px, 320px) scale(.81, .88) translate(-566px, -65px)",
		d: "M632 101L873 66C922 60 968 94 968 134C969 168 936 196 900 202L659 242C612 249 566 221 566 176C566 140 599 106 632 101Z",
	},
	{
		fill: "fill-seat-lavender",
		mobile: "translate(579px, 396px) scale(.90, 1.02) translate(-980px, -133px)",
		d: "M1044 133C1114 135 1190 193 1211 251C1240 331 1154 366 1133 309C1113 261 1071 232 1018 224C960 215 968 130 1044 133Z",
	},
	{
		fill: "fill-seat-indigo",
		mobile: "translate(733px, 612px) scale(.82, .91) translate(-1147px, -317px)",
		d: "M1217 334C1236 311 1269 311 1289 335L1346 404Q1368 432 1346 461L1288 537C1268 563 1235 564 1215 539L1159 467Q1135 437 1159 407Z",
	},
	{
		fill: "fill-seat-mint",
		mobile: "translate(617px, 1174px) scale(.91, 1.0) translate(-1047px, -578px)",
		d: "M1180 616C1241 530 1314 606 1297 686C1279 769 1192 824 1107 813C1040 805 1024 740 1088 700C1136 670 1151 654 1180 616Z",
	},
	{
		fill: "fill-seat-honey",
		mobile: "translate(296px, 1286px) scale(.81, .9) translate(-651px, -708px)",
		d: "M744 757Q749 759 752 754C792 689 868 700 904 744Q907 748 911 744C963 700 1027 742 1027 787C1027 828 994 855 960 845Q955 844 954 848C938 888 894 897 857 876Q854 874 851 877C814 917 766 907 739 868Q737 865 733 867C691 884 644 851 652 803C657 765 703 739 744 757Z",
	},
	{
		fill: "fill-seat-coral",
		mobile: "translate(20px, 1178px) scale(.78, .92) translate(-285px, -614px)",
		d: "M387 642C428 711 501 765 585 756C637 750 638 798 603 824C495 907 309 837 286 689C277 618 353 588 387 642Z",
	},
	{
		fill: "fill-seat-sky",
		mobile: "translate(-45px, 600px) scale(.9, .88) translate(-228px, -319px)",
		d: "M379 348L358 572Q355 604 320 594C266 579 224 519 228 451C233 384 293 319 349 319Q381 318 379 348Z",
	},
];

export function HomeCircle() {
	return (
		<div className="home-circle" aria-hidden="true">
			<svg aria-hidden="true" viewBox="0 0 1585 992" preserveAspectRatio="none">
				{seats.map(({ fill, d, mobile }, index) => (
					<g
						key={d}
						style={{ "--seat": index, "--mobile-position": mobile } as CSSProperties}
					>
						<path className={fill} d={d} />
					</g>
				))}
			</svg>
		</div>
	);
}
