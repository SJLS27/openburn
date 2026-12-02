// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Group, Path, Polygon, Rect } from 'fabric';
import { applySceneTransform, partFromObject } from './extract';
import { evenOddArea, placementMatrix } from './geometry';
import type { Pt } from './types';

function bounds(polys: Pt[][]) {
  const xs = polys.flat().map((p) => p.x);
  const ys = polys.flat().map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

const OPTS = { keepTextUnmirrored: true };

describe('nesting/extract', () => {
  it('reads a rect in scene coordinates', () => {
    const rect = new Rect({ left: 10, top: 20, width: 30, height: 15, strokeWidth: 0 });
    const part = partFromObject(rect, 'r', OPTS)!;
    expect(part.rings).toHaveLength(1);
    const b = bounds(part.rings);
    expect(b.minX).toBeCloseTo(10, 6);
    expect(b.minY).toBeCloseTo(20, 6);
    expect(b.maxX).toBeCloseTo(40, 6);
    expect(b.maxY).toBeCloseTo(35, 6);
  });

  it('keeps holes on the cut layer and fills engravings on other layers', () => {
    const outer = new Path('M 0 0 L 40 0 L 40 40 L 0 40 Z', { strokeWidth: 0 });
    const hole = new Path('M 10 10 L 30 10 L 30 30 L 10 30 Z', { strokeWidth: 0 });
    const engraving = new Polygon(
      [
        { x: 2, y: 2 },
        { x: 6, y: 2 },
        { x: 6, y: 6 },
      ],
      { strokeWidth: 0 },
    );
    (outer as unknown as { layerId: string }).layerId = 'cut';
    (hole as unknown as { layerId: string }).layerId = 'cut';
    (engraving as unknown as { layerId: string }).layerId = 'engrave';
    const group = new Group([outer, hole, engraving]);
    const part = partFromObject(group, 'g', OPTS)!;
    expect(part.rings).toHaveLength(2);
    expect(part.solids).toHaveLength(1);
    expect(evenOddArea(part.rings)).toBeCloseTo(1600 - 400, 3);
    expect(part.canMirror).toBe(true);
  });

  it('flattens curves and follows the group transform', () => {
    const curve = new Path('M 0 0 C 10 -10 20 10 30 0 L 30 20 L 0 20 Z', { strokeWidth: 0 });
    const group = new Group([curve], { left: 100, top: 50, angle: 90, strokeWidth: 0 });
    const part = partFromObject(group, 'c', OPTS)!;
    expect(part.rings[0].length).toBeGreaterThan(8);
    const b = bounds(part.rings);
    const br = group.getBoundingRect();
    expect(b.maxX - b.minX).toBeCloseTo(br.width, 0);
    expect(b.maxY - b.minY).toBeCloseTo(br.height, 0);
  });

  it('moves an object exactly like the placement transforms its geometry', () => {
    const rect = new Rect({ left: 5, top: 5, width: 20, height: 10, strokeWidth: 0 });
    const before = partFromObject(rect, 'r', OPTS)!;
    const m = placementMatrix({ angle: 30, mirrored: true, x: 50, y: 40 });
    const expected = before.rings[0].map((p) => ({
      x: m[0] * p.x + m[2] * p.y + m[4],
      y: m[1] * p.x + m[3] * p.y + m[5],
    }));
    applySceneTransform(rect, m);
    const after = partFromObject(rect, 'r', OPTS)!;
    const eb = bounds([expected]);
    const ab = bounds(after.rings);
    expect(ab.minX).toBeCloseTo(eb.minX, 6);
    expect(ab.minY).toBeCloseTo(eb.minY, 6);
    expect(ab.maxX).toBeCloseTo(eb.maxX, 6);
    expect(ab.maxY).toBeCloseTo(eb.maxY, 6);
  });
});
