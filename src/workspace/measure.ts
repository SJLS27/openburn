import type { Pt } from '@/gcode/types';

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LiveMeasure {
  width: number;
  height: number;
  /** Displacement of the top-left corner since the drag started. */
  dx: number;
  dy: number;
  /** Rotation in degrees. */
  angle: number;
  /** Length of a single selected line / measured segment, if any. */
  length?: number;
}

/**
 * Numbers shown while the user moves, scales or rotates a selection. The
 * bounding box is compared with the box captured when the gesture started, so
 * ΔX/ΔY measure the actual movement instead of the absolute position.
 */
export function liveMeasure(start: Box, current: Box, angle: number, length?: number): LiveMeasure {
  return {
    width: current.width,
    height: current.height,
    dx: current.left - start.left,
    dy: current.top - start.top,
    angle,
    ...(length !== undefined ? { length } : {}),
  };
}

/** Total length of a polyline, used for line / measure objects. */
export function polylineLength(points: Pt[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  return total;
}

/** Angle of a line in degrees, normalised to -180..180. */
export function segmentAngle(points: Pt[]): number {
  if (points.length < 2) return 0;
  const a = points[0];
  const b = points[points.length - 1];
  // Canvas Y grows downwards; flip it so "up" is positive like a protractor.
  const deg = (Math.atan2(-(b.y - a.y), b.x - a.x) * 180) / Math.PI;
  if (deg > 180) return deg - 360;
  if (deg <= -180) return deg + 360;
  return deg;
}

export interface MeasureReadout {
  length: number;
  dx: number;
  dy: number;
  /** Degrees, counter-clockwise from +X with Y up (protractor style). */
  angle: number;
}

/** Distance, horizontal/vertical components and angle between two points. */
export function measureBetween(a: Pt, b: Pt): MeasureReadout {
  return {
    length: Math.hypot(b.x - a.x, b.y - a.y),
    dx: Math.abs(b.x - a.x),
    dy: Math.abs(b.y - a.y),
    angle: segmentAngle([a, b]),
  };
}

export interface ShapeMetrics {
  width: number;
  height: number;
  /** Total length of every contour (the laser's cut length for a line layer). */
  perimeter: number;
  /** Even-odd area of the closed contours, or null when none is closed. */
  area: number | null;
}

/** Size, cut length and area of a shape from its flattened contours (mm). */
export function shapeMetrics(contours: { points: Pt[]; closed: boolean }[]): ShapeMetrics | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let perimeter = 0;
  const closed: Pt[][] = [];
  for (const c of contours) {
    for (const p of c.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    perimeter += polylineLength(c.points);
    if (c.closed && c.points.length >= 3) {
      const first = c.points[0];
      const last = c.points[c.points.length - 1];
      perimeter += Math.hypot(first.x - last.x, first.y - last.y);
      closed.push(c.points);
    }
  }
  if (!Number.isFinite(minX)) return null;
  return {
    width: maxX - minX,
    height: maxY - minY,
    perimeter,
    area: closed.length ? evenOddArea(closed) : null,
  };
}

function ringArea(ring: Pt[]): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    a += (ring[j].x + ring[i].x) * (ring[j].y - ring[i].y);
  }
  return Math.abs(a / 2);
}

function inside(p: Pt, ring: Pt[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

/** Area with holes subtracted (a ring inside an odd number of rings is a hole). */
function evenOddArea(rings: Pt[][]): number {
  let total = 0;
  rings.forEach((ring, i) => {
    const depth = rings.filter((other, j) => j !== i && inside(ring[0], other)).length;
    total += depth % 2 === 0 ? ringArea(ring) : -ringArea(ring);
  });
  return Math.max(0, total);
}

/** Points the measure tool snaps to, from the shapes' real geometry. */
export interface MeasureTargets {
  vertices: Pt[];
  midpoints: Pt[];
  centers: Pt[];
  segments: [Pt, Pt][];
}

/**
 * Build measure targets from flattened contours. Curves are flattened into
 * many short segments, so only segments longer than `minMidpointLength` get
 * a midpoint (the middle of a straight edge, not of every curve chord).
 */
export function measureTargets(
  contours: { points: Pt[]; closed: boolean }[],
  minMidpointLength = 1,
): MeasureTargets {
  const t: MeasureTargets = { vertices: [], midpoints: [], centers: [], segments: [] };
  for (const c of contours) {
    const pts = c.points;
    if (pts.length === 0) continue;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const n = pts.length;
    const last = c.closed ? n : n - 1;
    for (let i = 0; i < n; i += 1) {
      const p = pts[i];
      t.vertices.push(p);
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    for (let i = 0; i < last; i += 1) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      t.segments.push([a, b]);
      if (Math.hypot(b.x - a.x, b.y - a.y) >= minMidpointLength) {
        t.midpoints.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }
    if (c.closed) t.centers.push({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
  }
  return t;
}

export type MeasureSnapKind = 'vertex' | 'midpoint' | 'center' | 'edge';

/**
 * Snap a point for the measure tool: nodes first, then edge midpoints, shape
 * centres and finally the nearest point on any edge, within `radius` mm.
 */
export function snapMeasurePoint(
  p: Pt,
  targets: MeasureTargets,
  radius: number,
): { point: Pt; kind: MeasureSnapKind } | null {
  const nearest = (list: Pt[]) => {
    let best: Pt | null = null;
    let bestD = radius;
    for (const q of list) {
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d <= bestD) {
        best = q;
        bestD = d;
      }
    }
    return best;
  };
  const vertex = nearest(targets.vertices);
  if (vertex) return { point: { ...vertex }, kind: 'vertex' };
  const mid = nearest(targets.midpoints);
  if (mid) return { point: { ...mid }, kind: 'midpoint' };
  const center = nearest(targets.centers);
  if (center) return { point: { ...center }, kind: 'center' };
  let best: Pt | null = null;
  let bestD = radius;
  for (const [a, b] of targets.segments) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= bestD) {
      best = q;
      bestD = d;
    }
  }
  return best ? { point: best, kind: 'edge' } : null;
}
