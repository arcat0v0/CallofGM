import type { TokenData } from "../docs";
import type { MapPoint } from "../types";

/** token 坐标为未旋转左上角，宽高为格数。 */
export function tokenCenter(
	token: Pick<TokenData, "x" | "y" | "width" | "height">,
	gridSize: number,
): MapPoint {
	return {
		x: token.x + token.width * gridSize / 2,
		y: token.y + token.height * gridSize / 2,
	};
}
