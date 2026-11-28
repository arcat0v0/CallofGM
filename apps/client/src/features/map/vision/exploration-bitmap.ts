import type { MapPoint } from "@cogm/shared";

export class ExplorationBitmap {
	readonly cells: Uint8Array;

	constructor(readonly width: number, readonly height: number, runs?: readonly number[]) {
		this.cells = new Uint8Array(width * height);
		let offset = 0;
		for (const [i, length] of (runs ?? []).entries()) {
			if (i % 2) this.cells.fill(1, offset, offset + length);
			offset += length;
		}
	}

	merge(other: ExplorationBitmap): void {
		for (let i = 0; i < this.cells.length; i++) this.cells[i]! |= other.cells[i]!;
	}

	/** Scan through cell centers and fill spans, rather than testing every cell against every edge. */
	accumulate(
		polygons: readonly (readonly MapPoint[])[],
		scene: { width: number; height: number },
		visible?: (point: MapPoint) => boolean,
	): boolean {
		const dx = scene.width / this.width;
		const dy = scene.height / this.height;
		let changed = false;
		for (const points of polygons) {
			if (points.length < 3) continue;
			let minY = Infinity;
			let maxY = -Infinity;
			for (const point of points) {
				minY = Math.min(minY, point.y);
				maxY = Math.max(maxY, point.y);
			}
			const first = Math.max(0, Math.ceil(minY / dy - 0.5));
			const end = Math.min(this.height, Math.ceil(maxY / dy - 0.5));
			for (let row = first; row < end; row++) {
				const y = (row + 0.5) * dy;
				const crossings: number[] = [];
				let a = points.at(-1)!;
				for (const b of points) {
					if ((a.y > y) !== (b.y > y)) crossings.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
					a = b;
				}
				crossings.sort((left, right) => left - right);
				for (let i = 0; i + 1 < crossings.length; i += 2) {
					const start = Math.max(0, Math.ceil(crossings[i]! / dx - 0.5));
					const limit = Math.min(this.width, Math.ceil(crossings[i + 1]! / dx - 0.5));
					for (let col = start; col < limit; col++) {
						const index = row * this.width + col;
						if (this.cells[index] === 0 && (!visible || visible({ x: (col + 0.5) * dx, y }))) {
							this.cells[index] = 1;
							changed = true;
						}
					}
				}
			}
		}
		return changed;
	}

	encode(): number[] {
		const runs: number[] = [];
		let value = 0;
		let count = 0;
		for (const cell of this.cells) {
			if (cell === value) count++;
			else {
				runs.push(count);
				value = cell;
				count = 1;
			}
		}
		runs.push(count);
		return runs;
	}
}
