/**
 * "Grid" nesting engine.
 *
 * 1. Every part orientation is rasterised (see raster.ts) on a fine grid.
 * 2. A greedy pass places the parts one by one, largest first, trying a coarse
 *    set of orientations and keeping the position with the best key for the
 *    requested offcut (pack left, keep a corner square free, stay compact).
 * 3. A late-acceptance hill climbing then permutes the order and nudges
 *    orientations (fine rotation step, mirror) until the time budget runs out.
 *
 * Holes are handled for free: a ring part leaves its inside cells empty, so
 * small parts placed later can drop into them.
 */
import { frameFor, type Frame } from '../frame';
import {
  evenOddArea,
  extendBounds,
  emptyBounds,
  multiply,
  orientationMatrix,
  placementFromMatrix,
  simplify,
  transformRing,
  type Affine,
} from '../geometry';
import { Board, rasterize, type RasterPart } from '../raster';
import { createRng, type Rng } from '../rng';
import type {
  LeftoverMode,
  NestEngine,
  NestOptions,
  NestPart,
  NestResult,
  NestSheet,
  Placement,
  Pt,
} from '../types';

interface PreparedPart {
  /** Placement id (part id, or `${id}#n` for extra copies). */
  id: string;
  rings: Pt[][];
  solids: Pt[][];
  lines: Pt[][];
  /** Internal frame geometry is centred on the origin: scene → base. */
  baseMatrix: Affine;
  canMirror: boolean;
  area: number;
  extent: number;
}

interface Orientation {
  angleIndex: number;
  mirrored: boolean;
}

interface Gene extends Orientation {}

interface PlacedPart {
  part: number;
  o: Orientation;
  x: number;
  y: number;
}

/** Everything evaluate() accumulates while placing parts in order. */
interface PrefixState {
  cluster: ClusterBox;
  placed: PlacedPart[];
  unplaced: number[];
  keySum: number;
}

/** Board and state just before placing order[index]. */
interface Checkpoint {
  index: number;
  occ: Uint8Array;
  rowMaxX: Int32Array;
  state: PrefixState;
}

interface Evaluated {
  score: number;
  placed: PlacedPart[];
  unplaced: number[];
  genes: Gene[];
  board: Board;
  checkpoints: Checkpoint[];
}

/** Checkpoints kept per evaluated solution (each costs one byte per cell). */
const MAX_CHECKPOINTS = 6;

function cloneState(s: PrefixState): PrefixState {
  return { cluster: { ...s.cluster }, placed: s.placed.slice(), unplaced: s.unplaced.slice(), keySum: s.keySum };
}

function latestCheckpoint(list: Checkpoint[], from: number): Checkpoint | null {
  let best: Checkpoint | null = null;
  for (const c of list) if (c.index <= from && (!best || c.index > best.index)) best = c;
  return best;
}

const MAX_CELLS_PER_SIDE = 1200;
/** Separates the primary and secondary terms of a position key (cells < 1e5). */
const KEY_BIG = 1e6;
/** Orientations tried per part by the greedy pass (before mirroring). */
const GREEDY_ANGLES = 12;
const MIN_RES = 0.2;

/** Cell size used for a sheet, in mm. */
export function gridResolution(sheet: NestSheet): number {
  return Math.max(MIN_RES, Math.max(sheet.width, sheet.height) / MAX_CELLS_PER_SIDE);
}

export class GridSearch {
  readonly res: number;
  readonly frame: Frame;
  readonly W: number;
  readonly H: number;
  /** Internal mm coordinates of the board's cell (0, 0) corner. */
  readonly gx: number;
  readonly gy: number;
  readonly parts: PreparedPart[];
  readonly angles: number[];
  readonly coarse: number[];
  private readonly cache = new Map<string, RasterPart | null>();
  private readonly dilate: number;

  constructor(
    input: NestPart[],
    readonly sheet: NestSheet,
    readonly options: NestOptions,
  ) {
    this.res = gridResolution(sheet);
    this.frame = frameFor(sheet, options.leftover);
    this.dilate = Math.max(0, options.spacing) / 2;
    // The grid covers the usable area grown by the dilation halo so a part can
    // sit exactly `margin` from the edge.
    const inset = Math.max(0, options.margin) - this.dilate;
    this.gx = inset;
    this.gy = inset;
    this.W = Math.max(0, Math.floor((this.frame.width - 2 * inset) / this.res));
    this.H = Math.max(0, Math.floor((this.frame.height - 2 * inset) / this.res));

    const step = options.rotationStep > 0 ? options.rotationStep : 360;
    this.angles = [];
    for (let a = 0; a < 360 - 1e-9; a += step) this.angles.push(a);
    const k = Math.max(1, Math.round(this.angles.length / GREEDY_ANGLES));
    this.coarse = this.angles.map((_, i) => i).filter((i) => i % k === 0);

    this.parts = [];
    const tolerance = this.res / 4;
    for (const part of input) {
      const copies = Math.max(1, Math.floor(part.quantity || 1));
      const rings = part.rings.map((r) => simplify(transformRing(r, this.frame.toInternal), tolerance));
      const solids = part.solids.map((r) => simplify(transformRing(r, this.frame.toInternal), tolerance));
      const lines = part.lines.map((l) => simplify(transformRing(l, this.frame.toInternal), tolerance));
      const b = emptyBounds();
      [...rings, ...solids, ...lines].forEach((p) => extendBounds(b, p));
      if (!Number.isFinite(b.minX)) continue;
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const center: Affine = [1, 0, 0, 1, -cx, -cy];
      const centred = (list: Pt[][]) => list.map((p) => transformRing(p, center));
      const area =
        rings.length > 0
          ? evenOddArea(rings) + solids.reduce((s, r) => s + evenOddArea([r]), 0)
          : solids.reduce((s, r) => s + evenOddArea([r]), 0);
      for (let c = 0; c < copies; c += 1) {
        this.parts.push({
          id: c === 0 ? part.id : `${part.id}#${c}`,
          rings: centred(rings),
          solids: centred(solids),
          lines: centred(lines),
          baseMatrix: multiply(center, this.frame.toInternal),
          canMirror: part.canMirror && options.allowMirror,
          area: area > 0 ? area : (b.maxX - b.minX) * (b.maxY - b.minY),
          extent: Math.max(b.maxX - b.minX, b.maxY - b.minY),
        });
      }
    }
  }

  orientationsFor(part: number, angleIndices: number[]): Orientation[] {
    const out: Orientation[] = [];
    for (const angleIndex of angleIndices) {
      out.push({ angleIndex, mirrored: false });
      if (this.parts[part].canMirror) out.push({ angleIndex, mirrored: true });
    }
    return out;
  }

  raster(part: number, o: Orientation): RasterPart | null {
    const key = `${part}|${o.angleIndex}|${o.mirrored ? 1 : 0}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    const p = this.parts[part];
    const m = orientationMatrix(this.angles[o.angleIndex], o.mirrored);
    const rp = rasterize(
      {
        rings: p.rings.map((r) => transformRing(r, m)),
        solids: p.solids.map((r) => transformRing(r, m)),
        lines: p.lines.map((l) => transformRing(l, m)),
      },
      this.res,
      this.dilate,
    );
    this.cache.set(key, rp);
    return rp;
  }

  /**
   * Best position of one orientation on the board for the current mode, if
   * one beats `bound`. Each row only needs its leftmost fit (every key grows
   * with x), and rows are cut short as soon as a position can no longer beat
   * the best key found so far, across orientations too.
   */
  bestPosition(
    board: Board,
    rp: RasterPart,
    cluster: ClusterBox,
    bound = Infinity,
  ): { x: number; y: number; key: number } | null {
    const { mask } = rp;
    const { w, h } = mask;
    const mode = this.options.leftover.kind;
    let best: { x: number; y: number; key: number } | null = null;
    let limit = bound;
    const clusterW = cluster.maxX > cluster.minX ? cluster.maxX - cluster.minX : 0;
    for (let y = 0; y + h <= this.H; y += 1) {
      let xMax = Infinity;
      if (Number.isFinite(limit)) {
        if (mode === 'side') {
          xMax = Math.floor(limit / KEY_BIG) - w;
        } else if (mode === 'corner') {
          const allowed = -Math.floor(limit / KEY_BIG);
          if (this.H - y - h < allowed) xMax = this.W - w - allowed;
        } else if (Number.isFinite(cluster.minX)) {
          const rowH = Math.max(cluster.maxY, y + h) - Math.min(cluster.minY, y);
          const widthCap = limit / (10 * rowH);
          if (Math.max(clusterW, w) > widthCap) continue;
          xMax = Math.max(cluster.minX, Math.floor(cluster.minX + widthCap - w));
        }
        if (xMax < 0) continue;
      }
      const x = board.leftmostFit(mask, y, 0, xMax);
      if (x < 0) continue;
      const key = this.positionKey(mode, x, y, w, h, cluster);
      if (key < limit) {
        best = { x, y, key };
        limit = key;
      }
    }
    return best;
  }

  private positionKey(
    mode: LeftoverMode['kind'],
    x: number,
    y: number,
    w: number,
    h: number,
    c: ClusterBox,
  ): number {
    if (mode === 'side') return (x + w) * KEY_BIG + y;
    if (mode === 'corner') {
      const allowed = Math.max(this.W - (x + w), this.H - (y + h));
      return -allowed * KEY_BIG + x + y;
    }
    const minX = Math.min(c.minX, x);
    const minY = Math.min(c.minY, y);
    const maxX = Math.max(c.maxX, x + w);
    const maxY = Math.max(c.maxY, y + h);
    const span = Math.max(maxX - minX, maxY - minY);
    return ((maxX - minX) * (maxY - minY) + span * span * 0.25) * 10 + x + y;
  }

  /**
   * Place the parts in `order`, each with its gene, repairing genes that do
   * not fit. With `base`, the parts before `from` are known to be identical
   * to `base`'s, so placement resumes from its last checkpoint before `from`.
   */
  evaluate(order: number[], genes: Gene[], greedy: boolean, base?: Evaluated, from = 0): Evaluated {
    let start = 0;
    let board: Board;
    let state: PrefixState;
    const checkpoints: Checkpoint[] = [];
    const resume = base ? latestCheckpoint(base.checkpoints, from) : null;
    if (resume) {
      start = resume.index;
      board = Board.fromOccupancy(this.W, this.H, resume.occ, resume.rowMaxX);
      state = cloneState(resume.state);
      for (const c of base!.checkpoints) if (c.index <= start) checkpoints.push(c);
    } else {
      board = new Board(this.W, this.H);
      state = {
        cluster: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
        placed: [],
        unplaced: [],
        keySum: 0,
      };
    }
    const out = genes.slice();
    const every = Math.max(4, Math.ceil(order.length / MAX_CHECKPOINTS));
    for (let index = start; index < order.length; index += 1) {
      if (index > start && index % every === 0) {
        checkpoints.push({
          index,
          occ: board.occ.slice(),
          rowMaxX: board.rowMaxX.slice(),
          state: cloneState(state),
        });
      }
      const part = order[index];
      const tries = greedy
        ? this.orientationsFor(part, this.coarse)
        : [out[part], ...this.orientationsFor(part, this.coarse)];
      let chosen: { o: Orientation; x: number; y: number; key: number; rp: RasterPart } | null = null;
      for (let i = 0; i < tries.length; i += 1) {
        const o = tries[i];
        const rp = this.raster(part, o);
        if (!rp) continue;
        const pos = this.bestPosition(board, rp, state.cluster, chosen ? chosen.key : Infinity);
        if (pos) chosen = { o, rp, ...pos };
        // In search mode the gene wins whenever it fits; the coarse set is a repair.
        if (!greedy && i === 0 && chosen) break;
      }
      if (!chosen) {
        state.unplaced.push(part);
        continue;
      }
      board.place(chosen.rp.mask, chosen.x, chosen.y);
      const c = state.cluster;
      c.minX = Math.min(c.minX, chosen.x);
      c.minY = Math.min(c.minY, chosen.y);
      c.maxX = Math.max(c.maxX, chosen.x + chosen.rp.mask.w);
      c.maxY = Math.max(c.maxY, chosen.y + chosen.rp.mask.h);
      out[part] = chosen.o;
      state.keySum += chosen.x + chosen.y;
      state.placed.push({ part, o: chosen.o, x: chosen.x, y: chosen.y });
    }
    return {
      score: this.score(board, state.cluster, state.unplaced, state.placed.length, state.keySum),
      placed: state.placed,
      unplaced: state.unplaced,
      genes: out,
      board,
      checkpoints,
    };
  }

  private score(
    board: Board,
    cluster: ClusterBox,
    unplaced: number[],
    count: number,
    keySum: number,
  ): number {
    const missing = unplaced.reduce((s, p) => s + this.parts[p].area, 0) / (this.res * this.res);
    const compact = count > 0 ? keySum / (count * (this.W + this.H)) : 0;
    let primary: number;
    switch (this.options.leftover.kind) {
      case 'side':
        primary = board.usedWidth();
        break;
      case 'corner':
        primary = -board.bottomRightSquare();
        break;
      default: {
        const w = Math.max(0, cluster.maxX - cluster.minX);
        const h = Math.max(0, cluster.maxY - cluster.minY);
        primary = Math.sqrt(w * h + Math.max(w, h) ** 2 * 0.25);
      }
    }
    return missing * 1e6 + primary * 10 + compact;
  }

  /** Scene-space result of an evaluation. */
  toResult(ev: Evaluated, evaluations: number, elapsedMs: number): NestResult {
    let shiftX = 0;
    let shiftY = 0;
    if (this.options.leftover.kind === 'center' && ev.placed.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of ev.placed) {
        const m = this.raster(p.part, p.o)!.mask;
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x + m.w);
        maxY = Math.max(maxY, p.y + m.h);
      }
      shiftX = ((this.W - (maxX - minX)) / 2 - minX) * this.res;
      shiftY = ((this.H - (maxY - minY)) / 2 - minY) * this.res;
    }

    const placements: Placement[] = ev.placed.map((p) => {
      const part = this.parts[p.part];
      const rp = this.raster(p.part, p.o)!;
      const tx = this.gx + p.x * this.res - rp.originX + shiftX;
      const ty = this.gy + p.y * this.res - rp.originY + shiftY;
      const orient = orientationMatrix(this.angles[p.o.angleIndex], p.o.mirrored);
      const internal: Affine = [orient[0], orient[1], orient[2], orient[3], tx, ty];
      const m = multiply(this.frame.toScene, multiply(internal, part.baseMatrix));
      return placementFromMatrix(part.id, m);
    });

    const placedArea = ev.placed.reduce((s, p) => s + this.parts[p.part].area, 0);
    const sheetArea = this.sheet.width * this.sheet.height;
    let leftover: NestResult['leftover'] = null;
    if (this.options.leftover.kind !== 'center' && this.W > 0 && this.H > 0) {
      const r = ev.board.largestEmptyRect();
      // A rectangle touching the grid border extends to the sheet edge.
      const x0 = r.x === 0 ? 0 : this.gx + r.x * this.res;
      const y0 = r.y === 0 ? 0 : this.gy + r.y * this.res;
      const x1 = r.x + r.w >= this.W ? this.frame.width : this.gx + (r.x + r.w) * this.res;
      const y1 = r.y + r.h >= this.H ? this.frame.height : this.gy + (r.y + r.h) * this.res;
      const a = applyToScene(this.frame, x0, y0);
      const b = applyToScene(this.frame, x1, y1);
      leftover = {
        x: Math.min(a.x, b.x),
        y: Math.min(a.y, b.y),
        width: Math.abs(b.x - a.x),
        height: Math.abs(b.y - a.y),
      };
    }
    return {
      placements,
      unplaced: ev.unplaced.map((p) => this.parts[p].id),
      utilization: sheetArea > 0 ? placedArea / sheetArea : 0,
      score: ev.score,
      leftover,
      sharedEdges: [],
      evaluations,
      elapsedMs,
    };
  }

  initialOrder(variant: number, rng: Rng): number[] {
    const idx = this.parts.map((_, i) => i);
    const p = this.parts;
    switch (variant % 4) {
      case 1:
        return idx.sort((a, b) => p[b].extent - p[a].extent || p[b].area - p[a].area);
      case 2:
        return idx.sort((a, b) => p[b].area * p[b].extent - p[a].area * p[a].extent);
      case 3: {
        // Area order with a little noise.
        const noisy = idx.map((i) => ({ i, k: p[i].area * (0.7 + 0.6 * rng.next()) }));
        return noisy.sort((a, b) => b.k - a.k).map((n) => n.i);
      }
      default:
        return idx.sort((a, b) => p[b].area - p[a].area || p[b].extent - p[a].extent);
    }
  }
}

interface ClusterBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function applyToScene(frame: Frame, x: number, y: number): Pt {
  const m = frame.toScene;
  return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
}

function yieldToEvents(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** Late-acceptance history length. */
const LAHC_LENGTH = 30;

export const gridEngine: NestEngine = {
  id: 'grid',
  label: 'Grid search',
  async run(parts, sheet, options, onProgress, signal) {
    const start = now();
    const search = new GridSearch(parts, sheet, options);
    const rng = createRng(options.seed);
    const n = search.parts.length;
    const emptyGenes: Gene[] = search.parts.map(() => ({ angleIndex: 0, mirrored: false }));

    let order = search.initialOrder(options.variant, rng);
    let current = search.evaluate(order, emptyGenes, true);
    let best = current;
    let evaluations = 1;
    const elapsed = () => now() - start;
    onProgress(search.toResult(best, evaluations, elapsed()));

    if (n < 2 && search.angles.length < 2 && !search.parts.some((p) => p.canMirror)) {
      return search.toResult(best, evaluations, elapsed());
    }

    const history = new Array<number>(LAHC_LENGTH).fill(current.score);
    let lastReport = elapsed();
    let pendingReport = false;
    const budget = Math.max(0, options.timeLimit) * 1000;

    while (!signal.aborted && elapsed() < budget) {
      await yieldToEvents();
      if (signal.aborted) break;
      const candidateOrder = order.slice();
      const genes = current.genes.slice();
      const from = mutate(candidateOrder, genes, search, rng);
      const candidate = search.evaluate(candidateOrder, genes, false, current, from);
      evaluations += 1;
      const slot = evaluations % LAHC_LENGTH;
      if (candidate.score <= current.score || candidate.score <= history[slot]) {
        current = candidate;
        order = candidateOrder;
      }
      history[slot] = current.score;
      if (current.score < best.score - 1e-9) {
        best = current;
        pendingReport = true;
      }
      if (pendingReport && elapsed() - lastReport > 200) {
        onProgress(search.toResult(best, evaluations, elapsed()));
        lastReport = elapsed();
        pendingReport = false;
      }
    }
    const result = search.toResult(best, evaluations, elapsed());
    onProgress(result);
    return result;
  },
};

/** Apply one random move; returns the first order index it changed. */
function mutate(order: number[], genes: Gene[], search: GridSearch, rng: Rng): number {
  const n = order.length;
  const roll = rng.next();
  const nAngles = search.angles.length;
  if (n >= 2 && roll < 0.4) {
    // Swap with a nearby part: small, local moves are accepted more often.
    const i = rng.int(n);
    const j = Math.min(n - 1, Math.max(0, i + (rng.next() < 0.5 ? -1 : 1) * (1 + rng.int(4))));
    [order[i], order[j]] = [order[j], order[i]];
    return Math.min(i, j);
  }
  if (n >= 2 && roll < 0.55) {
    const i = rng.int(n);
    const [item] = order.splice(i, 1);
    const k = rng.int(n);
    order.splice(k, 0, item);
    return Math.min(i, k);
  }
  const index = rng.int(n);
  const part = order[index];
  const g = { ...genes[part] };
  const r = rng.next();
  if (search.parts[part].canMirror && r < 0.2) {
    g.mirrored = !g.mirrored;
  } else if (nAngles > 1 && r < 0.6) {
    const delta = 1 + rng.int(Math.max(1, Math.min(3, nAngles - 1)));
    g.angleIndex = (g.angleIndex + (rng.next() < 0.5 ? -delta : delta) + nAngles) % nAngles;
  } else if (nAngles > 1) {
    g.angleIndex = rng.int(nAngles);
  } else if (n >= 2) {
    const j = rng.int(n);
    [order[index], order[j]] = [order[j], order[index]];
    return Math.min(index, j);
  }
  genes[part] = g;
  return index;
}
