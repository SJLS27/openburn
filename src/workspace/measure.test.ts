import { describe, expect, it } from 'vitest';
import {
  liveMeasure,
  measureBetween,
  measureTargets,
  polylineLength,
  segmentAngle,
  shapeMetrics,
  snapMeasurePoint,
} from './measure';

describe('workspace/measure', () => {
  it('reports the current size and the movement since the start', () => {
    const m = liveMeasure(
      { left: 10, top: 20, width: 100, height: 50 },
      { left: 30, top: 5, width: 140, height: 70 },
      15,
    );
    expect(m).toMatchObject({ width: 140, height: 70, dx: 20, dy: -15, angle: 15 });
    expect(m.length).toBeUndefined();
  });

  it('includes the length of a line when given', () => {
    const m = liveMeasure(
      { left: 0, top: 0, width: 0, height: 0 },
      { left: 0, top: 0, width: 3, height: 4 },
      0,
      5,
    );
    expect(m.length).toBe(5);
  });

  it('measures polylines', () => {
    expect(
      polylineLength([
        { x: 0, y: 0 },
        { x: 3, y: 4 },
        { x: 3, y: 14 },
      ]),
    ).toBeCloseTo(15, 9);
    expect(polylineLength([])).toBe(0);
  });

  it('computes the segment angle', () => {
    expect(segmentAngle([{ x: 0, y: 0 }, { x: 10, y: 10 }])).toBeCloseTo(-45, 9);
    expect(segmentAngle([{ x: 0, y: 0 }, { x: 0, y: 10 }])).toBeCloseTo(-90, 9);
    expect(segmentAngle([{ x: 0, y: 0 }, { x: -10, y: 0 }])).toBeCloseTo(180, 9);
  });
});

describe('workspace/measure tool helpers', () => {
  it('splits a measure into length, horizontal and vertical parts', () => {
    const r = measureBetween({ x: 0, y: 0 }, { x: 30, y: -40 });
    expect(r.length).toBeCloseTo(50, 9);
    expect(r.dx).toBeCloseTo(30, 9);
    expect(r.dy).toBeCloseTo(40, 9);
    expect(r.angle).toBeCloseTo(53.13, 2);
  });

  it('gives a shape its size, cut length and area with holes removed', () => {
    const outer = { points: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 20 }, { x: 0, y: 20 }], closed: true };
    const hole = { points: [{ x: 10, y: 5 }, { x: 20, y: 5 }, { x: 20, y: 15 }, { x: 10, y: 15 }], closed: true };
    const m = shapeMetrics([outer, hole])!;
    expect(m.width).toBe(40);
    expect(m.height).toBe(20);
    expect(m.perimeter).toBeCloseTo(120 + 40, 9);
    expect(m.area).toBeCloseTo(800 - 100, 9);
    expect(shapeMetrics([{ points: [{ x: 0, y: 0 }, { x: 5, y: 0 }], closed: false }])!.area).toBeNull();
    expect(shapeMetrics([])).toBeNull();
  });

  it('snaps to nodes first, then midpoints, centres and edges', () => {
    const square = { points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }], closed: true };
    const t = measureTargets([square]);
    expect(snapMeasurePoint({ x: 9.6, y: 0.3 }, t, 1)).toEqual({ point: { x: 10, y: 0 }, kind: 'vertex' });
    expect(snapMeasurePoint({ x: 5.2, y: 0.4 }, t, 1)).toEqual({ point: { x: 5, y: 0 }, kind: 'midpoint' });
    expect(snapMeasurePoint({ x: 5.3, y: 5.4 }, t, 1)).toEqual({ point: { x: 5, y: 5 }, kind: 'center' });
    const edge = snapMeasurePoint({ x: 2.5, y: 9.4 }, t, 1)!;
    expect(edge.kind).toBe('edge');
    expect(edge.point.x).toBeCloseTo(2.5, 9);
    expect(edge.point.y).toBeCloseTo(10, 9);
    expect(snapMeasurePoint({ x: 30, y: 30 }, t, 1)).toBeNull();
  });

  it('only puts midpoints on straight edges, not on every curve chord', () => {
    const curve = { points: Array.from({ length: 20 }, (_, i) => ({ x: i * 0.2, y: Math.sin(i * 0.2) })), closed: false };
    expect(measureTargets([curve], 1).midpoints).toHaveLength(0);
  });
});
