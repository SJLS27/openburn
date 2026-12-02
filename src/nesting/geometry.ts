import type { Placement, Pt, Ring } from './types';

/** 2D affine matrix in Fabric order: [a, b, c, d, e, f] → x' = a·x + c·y + e. */
export type Affine = [number, number, number, number, number, number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function multiply(m: Affine, n: Affine): Affine {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function applyAffine(m: Affine, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

/** Mirror (x → -x) when asked, then rotate clockwise (Y down) by `angle` degrees. */
export function orientationMatrix(angle: number, mirrored: boolean): Affine {
  const rad = (angle * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const rot: Affine = [cos, sin, -sin, cos, 0, 0];
  return mirrored ? multiply(rot, [-1, 0, 0, 1, 0, 0]) : rot;
}

export function placementMatrix(p: Pick<Placement, 'angle' | 'mirrored' | 'x' | 'y'>): Affine {
  const m = orientationMatrix(p.angle, p.mirrored);
  m[4] = p.x;
  m[5] = p.y;
  return m;
}

/** Inverse of {@link placementMatrix} for rigid (rotation ± mirror) matrices. */
export function placementFromMatrix(partId: string, m: Affine): Placement {
  const det = m[0] * m[3] - m[1] * m[2];
  const mirrored = det < 0;
  // With a mirror the first column is (-cos, -sin); without it is (cos, sin).
  const cos = mirrored ? -m[0] : m[0];
  const sin = mirrored ? -m[1] : m[1];
  let angle = (Math.atan2(sin, cos) * 180) / Math.PI;
  angle = ((angle % 360) + 360) % 360;
  if (Math.abs(angle - 360) < 1e-9) angle = 0;
  return { partId, angle, mirrored, x: m[4], y: m[5] };
}

export function transformRing(ring: Ring, m: Affine): Ring {
  return ring.map((p) => applyAffine(m, p));
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function emptyBounds(): Bounds {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function extendBounds(b: Bounds, points: Pt[]): Bounds {
  for (const p of points) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.y < b.minY) b.minY = p.y;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}

export function signedArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    a += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  }
  return a / 2;
}

export function pointInRing(p: Pt, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/** Area of a set of rings filled with the even-odd rule (holes subtracted). */
export function evenOddArea(rings: Ring[]): number {
  let total = 0;
  for (let i = 0; i < rings.length; i += 1) {
    const ring = rings[i];
    if (ring.length < 3) continue;
    let depth = 0;
    for (let j = 0; j < rings.length; j += 1) {
      if (i !== j && rings[j].length >= 3 && pointInRing(ring[0], rings[j])) depth += 1;
    }
    const a = Math.abs(signedArea(ring));
    total += depth % 2 === 0 ? a : -a;
  }
  return Math.max(0, total);
}

/** Ramer–Douglas–Peucker simplification; keeps the first and last points. */
export function simplify(points: Pt[], tolerance: number): Pt[] {
  if (points.length <= 3 || tolerance <= 0) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i += 1) {
      const d = segmentDistance2(points[i], points[s], points[e]);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > tol2) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Squared distance from `p` to segment [a, b]. */
export function segmentDistance2(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const qx = a.x + t * dx - p.x;
  const qy = a.y + t * dy - p.y;
  return qx * qx + qy * qy;
}
