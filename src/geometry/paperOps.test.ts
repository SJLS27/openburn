// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Group, Path, Rect, type FabricObject } from 'fabric';
import { objectContours } from '@/gcode/geometry';
import paper from 'paper';
import { ensurePaper } from './paperSetup';
import { objectToSceneCompoundPathData, objectToScenePathData } from './paperOps';

type P = { x: number; y: number };

function bounds(points: P[]) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Where Fabric draws a rect's corners: its own box through its absolute matrix. */
function drawnCorners(rect: Rect): P[] {
  const m = rect.calcTransformMatrix();
  const w = rect.width / 2;
  const h = rect.height / 2;
  return [
    [-w, -h],
    [w, -h],
    [w, h],
    [-w, h],
  ].map(([x, y]) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] }));
}

function dataBounds(data: string | null) {
  ensurePaper();
  const item = new paper.CompoundPath(data ?? '');
  const b = item.bounds;
  item.remove();
  return { minX: b.x, minY: b.y, maxX: b.x + b.width, maxY: b.y + b.height };
}

/** Within 0.005 mm: toSVG() rounds coordinates to 4 decimals before Paper reads them. */
function expectSameBox(a: ReturnType<typeof bounds>, b: ReturnType<typeof bounds>) {
  expect(a.minX).toBeCloseTo(b.minX, 2);
  expect(a.minY).toBeCloseTo(b.minY, 2);
  expect(a.maxX).toBeCloseTo(b.maxX, 2);
  expect(a.maxY).toBeCloseTo(b.maxY, 2);
}

describe('geometry/paperOps scene geometry', () => {
  // The cut used to be re-aligned to getBoundingRect(), which includes the
  // stroke and, for a rotated object, the rotated box's hull: rotated parts
  // were cut millimetres away from where they are drawn.
  for (const angle of [0, 30, 45, 90, 137]) {
    it(`cuts a rect rotated ${angle}° where it is drawn`, () => {
      const rect = new Rect({ left: 50, top: 40, width: 60, height: 20, angle, strokeWidth: 2, stroke: '#f00', fill: '' });
      const expected = bounds(drawnCorners(rect));
      expectSameBox(bounds(objectContours(rect).flatMap((c) => c.points)), expected);
      expectSameBox(dataBounds(objectToSceneCompoundPathData(rect)), expected);
      expectSameBox(dataBounds(objectToScenePathData(rect)), expected);
    });
  }

  it('cuts a rotated, scaled group where its shapes are drawn', () => {
    const inner = new Rect({ left: 0, top: 0, width: 20, height: 10, strokeWidth: 1, stroke: '#f00', fill: '' });
    const tri = new Path('M 30 0 L 50 20 L 30 25 Z', { strokeWidth: 1, stroke: '#f00', fill: '' });
    const group = new Group([inner, tri], { left: 100, top: 60, angle: 33, scaleX: 1.5, scaleY: 1.5 });
    const cut = bounds(objectContours(group as FabricObject).flatMap((c) => c.points));
    const rectBox = bounds(drawnCorners(inner));
    // The rect is entirely inside the cut's bounds and touches its extremes
    // on the sides it reaches.
    expect(cut.minX).toBeLessThanOrEqual(rectBox.minX + 1e-3);
    expect(cut.minY).toBeLessThanOrEqual(rectBox.minY + 1e-3);
    const m = tri.calcTransformMatrix();
    const off = tri.pathOffset;
    const triPts = [
      [30, 0],
      [50, 20],
      [30, 25],
    ].map(([x, y]) => ({ x: m[0] * (x - off.x) + m[2] * (y - off.y) + m[4], y: m[1] * (x - off.x) + m[3] * (y - off.y) + m[5] }));
    expectSameBox(cut, bounds([...drawnCorners(inner), ...triPts]));
  });
});
