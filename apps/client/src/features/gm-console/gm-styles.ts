/**
 * GM 浮动卡属于美术层：两种配色下保持深色，调用处需同时展开 gmFloatingCardIsland。
 * 窄屏不显示舞台，毛玻璃后面是页面底色（浅色模式下为浅色），改用不透明的等效深色。
 */
export const gmFloatingCard =
	"stage-glass shadow-gm-float max-lg:bg-stage-glass-solid";
export const gmFloatingCardIsland = { "data-scheme-island": "dark" } as const;
