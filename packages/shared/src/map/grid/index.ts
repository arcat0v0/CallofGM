import type { GridGeometry } from "../types";
import type { MapGrid } from "./base";
import { GridlessGrid } from "./gridless";
import { HexGrid } from "./hex";
import { SquareGrid } from "./square";

export { MapGrid } from "./base";
export { GridlessGrid, HexGrid, SquareGrid };

export function createGrid(geometry: GridGeometry): MapGrid {
	switch (geometry.type) {
		case "square":
			return new SquareGrid(geometry);
		case "gridless":
			return new GridlessGrid(geometry);
		default:
			return new HexGrid(geometry);
	}
}
