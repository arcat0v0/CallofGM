/** Feather one cell around the explored edge without shrinking fully explored interiors. */
export function exploredCoverage(
	cells: Uint8Array,
	width: number,
	height: number,
	index: number,
	feather: boolean,
): number {
	if (!feather) return cells[index]!;
	const x = index % width;
	const y = Math.floor(index / width);
	let weight = 0;
	for (let dy = -1; dy <= 1; dy++) {
		for (let dx = -1; dx <= 1; dx++) {
			const col = Math.max(0, Math.min(width - 1, x + dx));
			const row = Math.max(0, Math.min(height - 1, y + dy));
			weight += cells[row * width + col]! * (2 - Math.abs(dx)) * (2 - Math.abs(dy));
		}
	}
	return Math.max(cells[index]! * 0.86, weight / 16);
}
