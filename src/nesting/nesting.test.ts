// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { gridEngine, GridSearch } from './engines/grid';
import { frameFor } from './frame';
import {
  applyAffine,
  evenOddArea,
  multiply,
  placementFromMatrix,
  placementMatrix,
  pointInRing,
} from './geometry';
import { Board, rasterize } from './raster';
import type { NestOptions, NestPart, NestResult, NestSheet, Pt, Ring } from './types';

const rect = (x: number, y: number, w: number, h: number): Ring => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

const circle = (cx: number, cy: number, r: number, n = 48): Ring =>
  Array.from({ length: n }, (_, i) => ({
    x: cx + r * Math.cos((2 * Math.PI * i) / n),
    y: cy + r * Math.sin((2 * Math.PI * i) / n),
  }));

const part = (id: string, rings: Ring[], extra: Partial<NestPart> = {}): NestPart => ({
  id,
  rings,
  solids: [],
  lines: [],
  canMirror: true,
  quantity: 1,
  ...extra,
});

const OPTIONS: NestOptions = {
  spacing: 1,
  margin: 0,
  rotationStep: 90,
  allowMirror: false,
  leftover: { kind: 'side', side: 'right' },
  commonLine: false,
  timeLimit: 0,
  seed: 1,
  variant: 0,
};

const SHEET: NestSheet = { x: 0, y: 0, width: 100, height: 100 };

function run(parts: NestPart[], options: Partial<NestOptions> = {}, sheet = SHEET): Promise<NestResult> {
  return gridEngine.run(parts, sheet, { ...OPTIONS, ...options }, () => {}, new AbortController().signal);
}

/** Part rings moved to their placement. */
function placedRings(parts: NestPart[], result: NestResult): Map<string, Ring[]> {
  const out = new Map<string, Ring[]>();
  for (const pl of result.placements) {
    const p = parts.find((q) => q.id === pl.partId)!;
    const m = placementMatrix(pl);
    out.set(
      pl.partId,
      p.rings.map((r) => r.map((pt) => applyAffine(m, pt))),
    );
  }
  return out;
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
}

/** Smallest distance between the outlines of two polygons (0 if they cross or nest). */
function ringDistance(a: Ring, b: Ring): number {
  if (pointInRing(a[0], b) || pointInRing(b[0], a)) return 0;
  let d = Infinity;
  for (const p of a) for (let i = 0; i < b.length; i += 1) d = Math.min(d, segDist(p, b[i], b[(i + 1) % b.length]));
  for (const p of b) for (let i = 0; i < a.length; i += 1) d = Math.min(d, segDist(p, a[i], a[(i + 1) % a.length]));
  return d;
}

describe('nesting/geometry', () => {
  it('round-trips placements through matrices', () => {
    for (const mirrored of [false, true]) {
      for (const angle of [0, 33, 90, 270]) {
        const p = placementFromMatrix('a', placementMatrix({ angle, mirrored, x: 5, y: -2 }));
        expect(p.mirrored).toBe(mirrored);
        expect(p.angle).toBeCloseTo(angle, 9);
        expect(p.x).toBe(5);
        expect(p.y).toBe(-2);
      }
    }
  });

  it('subtracts holes with the even-odd rule', () => {
    expect(evenOddArea([rect(0, 0, 10, 10), rect(2, 2, 4, 4)])).toBeCloseTo(84, 9);
  });

  it('maps every leftover frame back to the scene without mirroring', () => {
    const sheet = { x: 10, y: 20, width: 300, height: 200 };
    const modes = [
      { kind: 'side', side: 'left' },
      { kind: 'side', side: 'top' },
      { kind: 'side', side: 'bottom' },
      { kind: 'corner', corner: 'topLeft' },
    ] as const;
    for (const mode of modes) {
      const f = frameFor(sheet, mode);
      const back = multiply(f.toScene, f.toInternal);
      const p = applyAffine(back, { x: 42, y: 7 });
      expect(p.x).toBeCloseTo(42, 9);
      expect(p.y).toBeCloseTo(7, 9);
      // The internal frame covers exactly the sheet.
      const corner = applyAffine(f.toInternal, { x: sheet.x, y: sheet.y });
      expect([0, f.width]).toContainEqual(Math.round(corner.x));
      expect([0, f.height]).toContainEqual(Math.round(corner.y));
    }
  });
});

describe('nesting/raster', () => {
  it('covers the shape conservatively and keeps holes empty', () => {
    const rp = rasterize({ rings: [rect(0, 0, 10, 10), rect(3, 3, 4, 4)], solids: [], lines: [] }, 0.5, 0)!;
    expect(rp.mask.w).toBeGreaterThanOrEqual(20);
    expect(rp.mask.w).toBeLessThanOrEqual(23);
    // Some cells inside the hole are free.
    const board = new Board(rp.mask.w, rp.mask.h);
    board.place(rp.mask, 0, 0);
    const cx = Math.floor((5 - rp.originX) / 0.5);
    const cy = Math.floor((5 - rp.originY) / 0.5);
    expect(board.occ[cy * board.W + cx]).toBe(0);
    expect(rp.mask.cells).toBeGreaterThan(84 / 0.25);
  });

  it('finds the leftmost fit and jumps over obstacles', () => {
    const board = new Board(20, 5);
    const block = rasterize({ rings: [rect(0, 0, 2, 2)], solids: [], lines: [] }, 1, 0)!.mask;
    board.place(block, 0, 0);
    const x = board.leftmostFit(block, 0);
    expect(x).toBe(block.w);
    expect(board.fits(block, 0, 0)).toBe(false);
    expect(board.largestEmptyRect().w * board.largestEmptyRect().h).toBeGreaterThan(0);
  });
});

describe('nesting/grid engine', () => {
  it('places rectangles without overlap and keeps the spacing', async () => {
    const parts = [
      part('a', [rect(0, 0, 40, 20)]),
      part('b', [rect(0, 0, 30, 30)]),
      part('c', [rect(0, 0, 20, 45)]),
      part('d', [rect(0, 0, 25, 15)]),
    ];
    const result = await run(parts, { spacing: 2 });
    expect(result.unplaced).toEqual([]);
    const rings = placedRings(parts, result);
    const ids = [...rings.keys()];
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        expect(ringDistance(rings.get(ids[i])![0], rings.get(ids[j])![0])).toBeGreaterThanOrEqual(2 - 1e-6);
      }
    }
    // Everything stays on the sheet.
    for (const r of rings.values()) {
      for (const p of r[0]) {
        expect(p.x).toBeGreaterThanOrEqual(-1e-6);
        expect(p.y).toBeGreaterThanOrEqual(-1e-6);
        expect(p.x).toBeLessThanOrEqual(100 + 1e-6);
        expect(p.y).toBeLessThanOrEqual(100 + 1e-6);
      }
    }
  });

  it('respects the margin', async () => {
    const parts = [part('a', [rect(50, 50, 10, 10)])];
    const result = await run(parts, { margin: 5 });
    const r = placedRings(parts, result).get('a')![0];
    for (const p of r) {
      expect(p.x).toBeGreaterThanOrEqual(5 - 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(5 - 1e-6);
    }
  });

  it('reports parts that do not fit', async () => {
    const result = await run([part('big', [rect(0, 0, 150, 10)]), part('ok', [rect(0, 0, 10, 10)])], {
      rotationStep: 0,
    });
    expect(result.unplaced).toEqual(['big']);
    expect(result.placements.map((p) => p.partId)).toEqual(['ok']);
  });

  it('rotates a part that only fits sideways', async () => {
    const sheet = { x: 0, y: 0, width: 100, height: 30 };
    const result = await run([part('tall', [rect(0, 0, 10, 80)])], { rotationStep: 90 }, sheet);
    expect(result.unplaced).toEqual([]);
    expect(Math.round(result.placements[0].angle) % 180).toBe(90);
  });

  it('nests a small part inside the hole of a ring', async () => {
    const sheet = { x: 0, y: 0, width: 62, height: 62 };
    const ring = part('ring', [circle(30, 30, 30), circle(30, 30, 20)]);
    const disc = part('disc', [circle(0, 0, 12)]);
    const result = await run([ring, disc], { rotationStep: 0, spacing: 1 }, sheet);
    expect(result.unplaced).toEqual([]);
    const d = result.placements.find((p) => p.partId === 'disc')!;
    const centre = applyAffine(placementMatrix(d), { x: 0, y: 0 });
    const r = result.placements.find((p) => p.partId === 'ring')!;
    const ringCentre = applyAffine(placementMatrix(r), { x: 30, y: 30 });
    expect(Math.hypot(centre.x - ringCentre.x, centre.y - ringCentre.y)).toBeLessThan(8);
  });

  it('keeps the offcut on the requested side', async () => {
    const parts = Array.from({ length: 6 }, (_, i) => part(`p${i}`, [rect(0, 0, 20, 15)]));
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      const result = await run(parts, { leftover: { kind: 'side', side } });
      const lo = result.leftover!;
      if (side === 'right') expect(lo.x + lo.width).toBeCloseTo(100, 5);
      if (side === 'left') expect(lo.x).toBeCloseTo(0, 5);
      if (side === 'top') expect(lo.y).toBeCloseTo(0, 5);
      if (side === 'bottom') expect(lo.y + lo.height).toBeCloseTo(100, 5);
      expect(Math.min(lo.width, lo.height)).toBeGreaterThan(40);
      expect(Math.max(lo.width, lo.height)).toBeCloseTo(100, 5);
    }
  });

  it('keeps a square free in the requested corner', async () => {
    const parts = Array.from({ length: 6 }, (_, i) => part(`p${i}`, [rect(0, 0, 20, 15)]));
    const result = await run(parts, { leftover: { kind: 'corner', corner: 'topRight' } });
    const rings = [...placedRings(parts, result).values()].map((r) => r[0]);
    // Nothing intrudes a 50 mm square in the top-right corner.
    for (const r of rings) {
      const intrudes = r.some((p) => p.x > 50 + 1e-6 && p.y < 50 - 1e-6);
      expect(intrudes).toBe(false);
    }
  });

  it('never mirrors a part that must not be mirrored', async () => {
    const parts = Array.from({ length: 5 }, (_, i) =>
      part(`p${i}`, [[{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 0, y: 12 }]], { canMirror: i % 2 === 0 }),
    );
    const result = await run(parts, { allowMirror: true, rotationStep: 45, timeLimit: 0.3 });
    for (const pl of result.placements) {
      const p = parts.find((q) => q.id === pl.partId)!;
      if (!p.canMirror) expect(pl.mirrored).toBe(false);
    }
  });

  it('improves or keeps the greedy score while searching and stops on abort', async () => {
    const parts = Array.from({ length: 8 }, (_, i) =>
      part(`p${i}`, [[{ x: 0, y: 0 }, { x: 20 + i * 3, y: 0 }, { x: 0, y: 10 + i * 2 }]]),
    );
    const scores: number[] = [];
    const ctrl = new AbortController();
    const result = await gridEngine.run(
      parts,
      SHEET,
      { ...OPTIONS, rotationStep: 15, allowMirror: true, timeLimit: 5 },
      (r) => {
        scores.push(r.score);
        if (scores.length === 1) setTimeout(() => ctrl.abort(), 300);
      },
      ctrl.signal,
    );
    expect(result.elapsedMs).toBeLessThan(4000);
    expect(result.score).toBeLessThanOrEqual(scores[0]);
    for (let i = 1; i < scores.length; i += 1) expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
  });

  it('expands quantities into numbered copies', () => {
    const search = new GridSearch([part('a', [rect(0, 0, 5, 5)], { quantity: 3 })], SHEET, OPTIONS);
    expect(search.parts.map((p) => p.id)).toEqual(['a', 'a#1', 'a#2']);
  });
});

