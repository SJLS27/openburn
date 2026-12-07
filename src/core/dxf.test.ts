// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { FabricObject } from 'fabric';
import { ellipsePoints, parseDxf, splinePoints } from './dxf';

/** Build a minimal DXF with the given entity bodies (group code/value pairs). */
function dxf(entities: [number, string | number][][], insunits = 4): string {
  const lines: (string | number)[] = [0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, insunits, 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES'];
  for (const e of entities) for (const [c, v] of e) lines.push(c, v);
  lines.push(0, 'ENDSEC', 0, 'EOF');
  return lines.join('\r\n');
}

function spline(degree: number, knots: number[], points: [number, number][], flags = 8, weights?: number[]): [number, string | number][] {
  const body: [number, string | number][] = [[0, 'SPLINE'], [8, '0'], [70, flags], [71, degree], [72, knots.length], [73, points.length]];
  knots.forEach((k) => body.push([40, k]));
  weights?.forEach((w) => body.push([41, w]));
  points.forEach(([x, y]) => body.push([10, x], [20, y], [30, 0]));
  return body;
}

function toMap(body: [number, string | number][]): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  for (const [c, v] of body.slice(1)) (map[c] ??= []).push(String(v));
  return map;
}

describe('core/dxf SPLINE and ELLIPSE', () => {
  it('reads a closed degree-1 spline as a polygon with its corners only', () => {
    const square = spline(1, [0, 0, 1, 2, 3, 4, 4], [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], 9);
    const [obj] = parseDxf(dxf([square])) as (FabricObject & { points: { x: number; y: number }[] })[];
    expect(obj.type).toBe('polygon');
    expect(obj.points).toHaveLength(4);
    const xs = obj.points.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(10, 9);
  });

  it('evaluates a clamped cubic spline like the matching Bézier curve', () => {
    const ctrl: [number, number][] = [[0, 0], [0, 10], [20, 10], [20, 0]];
    const pts = splinePoints(toMap(spline(3, [0, 0, 0, 0, 1, 1, 1, 1], ctrl)));
    expect(pts[0]).toEqual({ x: 0, y: 0 });
    expect(pts[pts.length - 1]).toEqual({ x: 20, y: 0 });
    // B(0.5) of that Bézier is (10, 7.5).
    const mid = pts[Math.floor(pts.length / 2)];
    expect(mid.x).toBeCloseTo(10, 9);
    expect(mid.y).toBeCloseTo(7.5, 9);
  });

  it('keeps straight cubic segments as two points (CorelDRAW outlines)', () => {
    const line: [number, number][] = [[0, 0], [1, 0], [2, 0], [3, 0]];
    expect(splinePoints(toMap(spline(3, [0, 0, 0, 0, 1, 1, 1, 1], line)))).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 0 },
    ]);
  });

  it('honours weights (a rational quarter circle stays on its radius)', () => {
    const w = Math.SQRT1_2;
    const pts = splinePoints(toMap(spline(2, [0, 0, 0, 1, 1, 1], [[10, 0], [10, 10], [0, 10]], 8, [1, w, 1])));
    for (const p of pts) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 9);
  });

  it('reads a full ellipse along its rotated major axis', () => {
    const body: [number, string | number][] = [[0, 'ELLIPSE'], [10, 5], [20, 5], [30, 0], [11, 0], [21, 8], [31, 0], [40, 0.5], [41, 0], [42, Math.PI * 2]];
    const pts = ellipsePoints(toMap(body));
    const ys = pts.map((p) => p.y);
    const xs = pts.map((p) => p.x);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(16, 6);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(8, 6);
    const [obj] = parseDxf(dxf([body]));
    expect(obj.type).toBe('polygon');
  });

  it('imports a file made only of splines instead of failing', () => {
    const a = spline(1, [0, 0, 1, 1], [[0, 0], [10, 0]]);
    const b = spline(1, [0, 0, 1, 1], [[0, 5], [10, 5]]);
    expect(() => parseDxf(dxf([a, b]))).not.toThrow();
  });
});
