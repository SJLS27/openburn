import { describe, expect, it } from 'vitest';
import { optimizePlan, optimizeSegments, refreshItem, segmentsLength } from '@/gcode/optimize';
import { DEFAULT_OPTIMIZATION, type PlanSegment } from '@/gcode/types';

function cut(x0: number, x1: number, layerId = 'L1'): PlanSegment {
  return {
    kind: 'cut',
    layerId,
    points: [
      { x: x0, y: 0 },
      { x: x1, y: 0 },
    ],
  };
}

describe('gcode/optimize', () => {
  it('sums only cut segments, ignoring rapids', () => {
    const segments: PlanSegment[] = [
      { kind: 'rapid', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
      cut(0, 10),
      { kind: 'rapid', points: [{ x: 10, y: 0 }, { x: 50, y: 0 }] },
      cut(50, 60),
    ];
    expect(segmentsLength(segments)).toBe(20);
  });

  it('keeps every cut segment and recomputes rapids', () => {
    const out = optimizeSegments([cut(0, 10), cut(50, 60)], {
      ...DEFAULT_OPTIMIZATION,
    });

    const cuts = out.filter((s) => s.kind === 'cut');
    expect(cuts).toHaveLength(2);
    expect(segmentsLength(out)).toBe(20);
    // The planner always starts from the origin, so the nearest shape comes
    // first regardless of the input order.
    expect(out[0].kind).toBe('rapid');
    expect(Math.min(...cuts[0].points.map((p) => p.x))).toBeLessThan(20);
  });

  it('visits the closest shape first to reduce travel', () => {
    const far = cut(200, 210);
    const near = cut(0, 10);
    const out = optimizeSegments([far, near], {
      ...DEFAULT_OPTIMIZATION,
      reduceTravel: true,
    });

    const firstCut = out.find((s) => s.kind === 'cut');
    expect(firstCut).toBeDefined();
    expect(Math.min(...firstCut!.points.map((p) => p.x))).toBeLessThan(20);
  });

  it('preserves creation order when planning is disabled', () => {
    const out = optimizeSegments([cut(200, 210), cut(0, 10)], {
      ...DEFAULT_OPTIMIZATION,
      enabled: false,
    });

    const cuts = out.filter((s) => s.kind === 'cut');
    expect(cuts[0].points[0].x).toBe(200);
  });

  it('returns an empty plan for empty input', () => {
    expect(optimizeSegments([], DEFAULT_OPTIMIZATION)).toEqual([]);
  });
});

describe('cut planner constraints', () => {
  function square(low: number, high: number): PlanSegment {
    return { kind: 'cut', layerId: 'L1', points: [
      { x: high, y: high }, { x: low, y: high }, { x: low, y: low },
      { x: high, y: low }, { x: high, y: high },
    ] };
  }

  it('moves to the rotated start of every pass before cutting', () => {
    const seg = square(0, 10);
    const pass: PlanSegment[] = [{ kind: 'rapid', points: [seg.points[0]] }, seg];
    const origin = { x: 0, y: 0 };
    const item = refreshItem({
      layerIndex: 0, groupIndex: 0, priority: 0, segments: [...pass, ...pass],
      start: origin, end: origin, centroid: origin, area: 0,
      bbox: { minX: 0, minY: 0, maxX: 10, maxY: 10 }, closed: true, reversible: true,
    });
    const out = optimizePlan([item], DEFAULT_OPTIMIZATION);
    expect(out.map((s) => s.kind)).toEqual(['rapid', 'cut', 'rapid', 'cut']);
    expect(out.map((s) => s.points[0])).toEqual([origin, origin, origin, origin]);
  });

  it('preserves the start and move powers of a ramped contour', () => {
    const seg = { ...square(0, 10), powers: [0, 5, 10, 20, 5] };
    const out = optimizeSegments([seg], DEFAULT_OPTIMIZATION);
    expect(out.find((s) => s.kind === 'cut')).toEqual(seg);
  });

  it('cuts a nested contour before a closer enclosing contour', () => {
    const out = optimizeSegments([square(0, 20), square(5, 10)], DEFAULT_OPTIMIZATION);
    expect(out.find((s) => s.kind === 'cut')?.points[0]).toEqual({ x: 5, y: 5 });
  });

  it('honours direction order even when reducing travel', () => {
    const out = optimizeSegments([cut(0, 1), cut(10, 11), cut(30, 31)], {
      ...DEFAULT_OPTIMIZATION, cutInDirectionOrder: 'rightLeft',
    });
    expect(out.filter((s) => s.kind === 'cut').map((s) => Math.min(...s.points.map(p => p.x))))
      .toEqual([30, 10, 0]);
  });

  it('leaves duplicate cuts alone when optimization is disabled', () => {
    const out = optimizeSegments([cut(0, 1), cut(0, 1)], {
      ...DEFAULT_OPTIMIZATION, enabled: false, removeOverlapping: true,
    });
    expect(segmentsLength(out)).toBe(2);
  });

  it('keeps coincident passes with distinct depth or power', () => {
    const out = optimizeSegments([cut(0, 1), { ...cut(0, 1), z: -1 }, { ...cut(0, 1), power: 40 }, cut(0, 1)], {
      ...DEFAULT_OPTIMIZATION, removeOverlapping: true,
    });
    expect(segmentsLength(out)).toBe(3);
  });

  it('does not interleave later layers when the first layer repeats', () => {
    const out = optimizeSegments([cut(3, 4, 'a'), cut(2, 3, 'b'), cut(5, 6, 'a'), cut(0, 1, 'c')], DEFAULT_OPTIMIZATION);
    expect(out.filter((s) => s.kind === 'cut').map((s) => s.layerId)).toEqual(['a', 'a', 'b', 'c']);
  });
});
