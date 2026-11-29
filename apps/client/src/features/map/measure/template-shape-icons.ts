import { Circle, MoveUpRight, Square, Triangle, type LucideIcon } from "lucide-react";
import type { TemplateShape } from "./template-params";

/** 各模板形状在按钮 / 面板里的图标 */
export const TEMPLATE_SHAPE_ICONS: Record<TemplateShape, LucideIcon> = {
	circle: Circle,
	cone: Triangle,
	ray: MoveUpRight,
	rect: Square,
};
