/**
 * Raster toolkit for nesting: parts and the sheet become occupancy grids.
 *
 * Working on cells instead of exact polygons makes concave parts, holes
 * (small parts nested inside a ring), free rotation and "largest offcut"
 * measures trivial and robust. The rasterisation is conservative: a cell is
 * marked whenever the part dilated by half the spacing may touch it, so two
 * parts whose masks do not overlap are always at least `spacing` apart.
 */
import { segmentDistance2 } from './geometry';
import type { Pt, Ring } from './types';

/** A part orientation as rows of horizontal runs of occupied cells. */
export interface Mask {
  w: number;
  h: number;
  /** runs of row r are runs[rowStart[r] .. rowStart[r + 1]) as (start, length) pairs. */
  rowStart: Int32Array;
  runs: Int32Array;
  cells: number;
}

export interface RasterPart {
  mask: Mask;
  /** Geometry coordinates of the mask's top-left cell corner. */
  originX: number;
  originY: number;
}

export interface RasterInput {
  rings: Ring[];
  solids: Ring[];
  lines: Pt[][];
}

/**
 * Rasterise geometry at `res` mm per cell, dilated by `dilate` mm.
 * Returns null when the geometry is empty.
 */
export function rasterize(input: RasterInput, res: number, dilate: number): RasterPart | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const all = [...input.rings, ...input.solids, ...input.lines];
  for (const poly of all) {
    for (const p of poly) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) return null;

  // Halo: a cell is marked when its centre is within this distance of an edge.
  const halo = dilate + res * Math.SQRT1_2;
  const pad = halo + res;
  const ox = minX - pad;
  const oy = minY - pad;
  const w = Math.ceil((maxX - minX + 2 * pad) / res) + 1;
  const h = Math.ceil((maxY - minY + 2 * pad) / res) + 1;
  const grid = new Uint8Array(w * h);

  fillEvenOdd(grid, w, h, ox, oy, res, input.rings);
  for (const solid of input.solids) fillEvenOdd(grid, w, h, ox, oy, res, [solid]);

  const halo2 = halo * halo;
  const strokeEdges = (poly: Pt[], closed: boolean) => {
    const n = poly.length;
    if (n === 1) markSegment(grid, w, h, ox, oy, res, poly[0], poly[0], halo, halo2);
    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i += 1) {
      markSegment(grid, w, h, ox, oy, res, poly[i], poly[(i + 1) % n], halo, halo2);
    }
  };
  input.rings.forEach((r) => strokeEdges(r, true));
  input.solids.forEach((r) => strokeEdges(r, true));
  input.lines.forEach((l) => strokeEdges(l, false));

  return trimToMask(grid, w, h, ox, oy, res);
}

function fillEvenOdd(
  grid: Uint8Array,
  w: number,
  h: number,
  ox: number,
  oy: number,
  res: number,
  rings: Ring[],
): void {
  const rows: number[][] = Array.from({ length: h }, () => []);
  let any = false;
  for (const ring of rings) {
    const n = ring.length;
    if (n < 3) continue;
    for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
      const a = ring[j];
      const b = ring[i];
      if (a.y === b.y) continue;
      const y0 = Math.min(a.y, b.y);
      const y1 = Math.max(a.y, b.y);
      // Row centres yc = oy + (r + 0.5)·res with y0 <= yc < y1.
      const r0 = Math.max(0, Math.ceil((y0 - oy) / res - 0.5));
      const r1 = Math.min(h - 1, Math.ceil((y1 - oy) / res - 0.5) - 1);
      for (let r = r0; r <= r1; r += 1) {
        const yc = oy + (r + 0.5) * res;
        rows[r].push(a.x + ((yc - a.y) * (b.x - a.x)) / (b.y - a.y));
        any = true;
      }
    }
  }
  if (!any) return;
  for (let r = 0; r < h; r += 1) {
    const xs = rows[r];
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - ox) / res - 0.5));
      const c1 = Math.min(w - 1, Math.floor((xs[k + 1] - ox) / res - 0.5));
      const base = r * w;
      for (let c = c0; c <= c1; c += 1) grid[base + c] = 1;
    }
  }
}

function markSegment(
  grid: Uint8Array,
  w: number,
  h: number,
  ox: number,
  oy: number,
  res: number,
  a: Pt,
  b: Pt,
  halo: number,
  halo2: number,
): void {
  const c0 = Math.max(0, Math.floor((Math.min(a.x, b.x) - halo - ox) / res - 0.5));
  const c1 = Math.min(w - 1, Math.ceil((Math.max(a.x, b.x) + halo - ox) / res - 0.5));
  const r0 = Math.max(0, Math.floor((Math.min(a.y, b.y) - halo - oy) / res - 0.5));
  const r1 = Math.min(h - 1, Math.ceil((Math.max(a.y, b.y) + halo - oy) / res - 0.5));
  const p = { x: 0, y: 0 };
  for (let r = r0; r <= r1; r += 1) {
    p.y = oy + (r + 0.5) * res;
    const base = r * w;
    for (let c = c0; c <= c1; c += 1) {
      if (grid[base + c]) continue;
      p.x = ox + (c + 0.5) * res;
      if (segmentDistance2(p, a, b) <= halo2) grid[base + c] = 1;
    }
  }
}

function trimToMask(
  grid: Uint8Array,
  w: number,
  h: number,
  ox: number,
  oy: number,
  res: number,
): RasterPart | null {
  let minC = w;
  let maxC = -1;
  let minR = h;
  let maxR = -1;
  for (let r = 0; r < h; r += 1) {
    const base = r * w;
    for (let c = 0; c < w; c += 1) {
      if (!grid[base + c]) continue;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
  }
  if (maxC < 0) return null;
  const mw = maxC - minC + 1;
  const mh = maxR - minR + 1;
  const rowStart = new Int32Array(mh + 1);
  const runs: number[] = [];
  let cells = 0;
  for (let r = 0; r < mh; r += 1) {
    rowStart[r] = runs.length;
    const base = (r + minR) * w + minC;
    let c = 0;
    while (c < mw) {
      if (!grid[base + c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < mw && grid[base + c]) c += 1;
      runs.push(start, c - start);
      cells += c - start;
    }
  }
  rowStart[mh] = runs.length;
  return {
    mask: { w: mw, h: mh, rowStart, runs: Int32Array.from(runs), cells },
    originX: ox + minC * res,
    originY: oy + minR * res,
  };
}

/**
 * The sheet as an occupancy grid. `free[y·W + x]` is the number of free cells
 * from x to the right on row y, which lets the search jump over obstacles.
 */
export class Board {
  readonly occ: Uint8Array;
  readonly free: Int32Array;
  /** Rightmost occupied column per row, -1 when the row is empty. */
  readonly rowMaxX: Int32Array;

  constructor(
    readonly W: number,
    readonly H: number,
    init = true,
  ) {
    this.occ = new Uint8Array(W * H);
    this.free = new Int32Array(W * H);
    this.rowMaxX = new Int32Array(H).fill(-1);
    if (init) for (let y = 0; y < H; y += 1) this.recomputeRow(y);
  }

  /** A board restored from a saved occupancy grid. */
  static fromOccupancy(W: number, H: number, occ: Uint8Array, rowMaxX: Int32Array): Board {
    const b = new Board(W, H, false);
    b.occ.set(occ);
    b.rowMaxX.set(rowMaxX);
    for (let y = 0; y < H; y += 1) b.recomputeRow(y);
    return b;
  }

  private recomputeRow(y: number): void {
    const W = this.W;
    const base = y * W;
    let run = 0;
    for (let x = W - 1; x >= 0; x -= 1) {
      run = this.occ[base + x] ? 0 : run + 1;
      this.free[base + x] = run;
    }
  }

  /**
   * Leftmost x in [x0, xMax] where `mask` fits with its top row on board row
   * y, or -1.
   */
  leftmostFit(mask: Mask, y: number, x0 = 0, xMax = Infinity): number {
    const { W } = this;
    const { h, rowStart, runs } = mask;
    if (y < 0 || y + h > this.H) return -1;
    const maxX = Math.min(W - mask.w, xMax);
    let x = x0;
    let first = 0;
    outer: while (x <= maxX) {
      for (let k = 0; k < h; k += 1) {
        const r = first + k < h ? first + k : first + k - h;
        const base = (y + r) * W + x;
        for (let i = rowStart[r]; i < rowStart[r + 1]; i += 2) {
          const d = this.free[base + runs[i]];
          if (d < runs[i + 1]) {
            x += d + 1;
            first = r;
            continue outer;
          }
        }
      }
      return x;
    }
    return -1;
  }

  fits(mask: Mask, x: number, y: number): boolean {
    return x >= 0 && this.leftmostFit(mask, y, x) === x;
  }

  place(mask: Mask, x: number, y: number): void {
    const { W } = this;
    const { h, rowStart, runs } = mask;
    for (let r = 0; r < h; r += 1) {
      const row = y + r;
      const base = row * W + x;
      let touched = false;
      for (let i = rowStart[r]; i < rowStart[r + 1]; i += 2) {
        const s = runs[i];
        const len = runs[i + 1];
        this.occ.fill(1, base + s, base + s + len);
        const end = x + s + len - 1;
        if (end > this.rowMaxX[row]) this.rowMaxX[row] = end;
        touched = true;
      }
      if (touched) this.recomputeRow(row);
    }
  }

  /**
   * Side of the largest empty square anchored at the bottom-right corner,
   * in cells.
   */
  bottomRightSquare(): number {
    let s = Math.min(this.W, this.H);
    for (let y = 0; y < this.H; y += 1) {
      const mx = this.rowMaxX[y];
      if (mx < 0) continue;
      const allowed = Math.max(this.W - 1 - mx, this.H - 1 - y);
      if (allowed < s) s = allowed;
    }
    return s;
  }

  /** Columns used from the left edge (rightmost occupied column + 1). */
  usedWidth(): number {
    let m = -1;
    for (let y = 0; y < this.H; y += 1) if (this.rowMaxX[y] > m) m = this.rowMaxX[y];
    return m + 1;
  }

  /** Largest empty axis-aligned rectangle (histogram method), in cells. */
  largestEmptyRect(): { x: number; y: number; w: number; h: number } {
    const { W, H, occ } = this;
    const heights = new Int32Array(W);
    const stack = new Int32Array(W + 1);
    let best = { x: 0, y: 0, w: 0, h: 0 };
    let bestArea = 0;
    for (let y = 0; y < H; y += 1) {
      const base = y * W;
      for (let x = 0; x < W; x += 1) heights[x] = occ[base + x] ? 0 : heights[x] + 1;
      let top = 0;
      for (let x = 0; x <= W; x += 1) {
        const hx = x < W ? heights[x] : 0;
        while (top > 0 && heights[stack[top - 1]] >= hx) {
          const hh = heights[stack[top - 1]];
          top -= 1;
          const left = top > 0 ? stack[top - 1] + 1 : 0;
          const area = hh * (x - left);
          if (area > bestArea) {
            bestArea = area;
            best = { x: left, y: y - hh + 1, w: x - left, h: hh };
          }
        }
        stack[top] = x;
        top += 1;
      }
    }
    return best;
  }
}
