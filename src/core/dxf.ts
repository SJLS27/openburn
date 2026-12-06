import {
  Ellipse,
  FabricObject,
  Group,
  Line,
  Polygon,
  Polyline,
  Textbox,
} from 'fabric';

interface Pair {
  code: number;
  value: string;
}

interface Vec {
  x: number;
  y: number;
}

const deg = (d: number) => (d * Math.PI) / 180;

function pairs(text: string): Pair[] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i].trim(), 10);
    if (!Number.isFinite(code)) continue;
    out.push({ code, value: lines[i + 1] ?? '' });
  }
  return out;
}

function num(p: Pair[]): Record<number, string[]> {
  const map: Record<number, string[]> = {};
  for (const pair of p) {
    (map[pair.code] ??= []).push(pair.value);
  }
  return map;
}

function toVec(map: Record<number, string[]>, xCode = 10, yCode = 20): Vec {
  return {
    x: Number.parseFloat(map[xCode]?.[0] ?? '0') || 0,
    y: Number.parseFloat(map[yCode]?.[0] ?? '0') || 0,
  };
}

/**
 * Minimal DXF reader: LINE, LWPOLYLINE, POLYLINE/VERTEX, CIRCLE, ARC, ELLIPSE,
 * SPLINE and TEXT. Enough for the vector artwork commonly exported by CAD and
 * drawing tools (CorelDRAW, for instance, writes every outline as a SPLINE).
 */
export function parseDxf(text: string): FabricObject[] {
  if (!/SECTION/i.test(text)) throw new Error('Not a DXF file');

  const all = pairs(text);

  // Header units: 1 inch, 5 cm, 6 m. Default: millimetres.
  let unitScale = 1;
  for (let i = 0; i < all.length - 1; i += 1) {
    if (all[i].code === 9 && all[i].value === '$INSUNITS') {
      const value = Number.parseInt(all[i + 1].value, 10);
      if (value === 1) unitScale = 25.4;
      else if (value === 5) unitScale = 10;
      else if (value === 6) unitScale = 1000;
      break;
    }
  }

  const objects: FabricObject[] = [];
  let i = 0;
  while (i < all.length && !(all[i].code === 2 && all[i].value === 'ENTITIES')) i += 1;
  i += 1;

  let activePolyline: { points: Vec[]; closed: boolean } | null = null;

  const flushPolyline = () => {
    if (!activePolyline) return;
    if (activePolyline.points.length >= 2) {
      objects.push(makePolyline(activePolyline.points, activePolyline.closed));
    }
    activePolyline = null;
  };

  while (i < all.length) {
    const pair = all[i];
    if (pair.code === 0 && pair.value === 'ENDSEC') break;
    if (pair.code !== 0) {
      i += 1;
      continue;
    }

    const type = pair.value;
    let j = i + 1;
    const body: Pair[] = [];
    while (j < all.length && all[j].code !== 0) {
      body.push(all[j]);
      j += 1;
    }
    const map = num(body);

    switch (type) {
      case 'LINE': {
        const a = toVec(map);
        const b = toVec(map, 11, 21);
        objects.push(
          new Line(
            [a.x * unitScale, -a.y * unitScale, b.x * unitScale, -b.y * unitScale],
            { fill: 'transparent', objectCaching: false },
          ),
        );
        break;
      }
      case 'CIRCLE': {
        const c = toVec(map);
        const r = (Number.parseFloat(map[40]?.[0] ?? '0') || 0) * unitScale;
        objects.push(
          new Ellipse({
            left: c.x * unitScale - r,
            top: -c.y * unitScale - r,
            rx: r,
            ry: r,
            fill: 'transparent',
            objectCaching: false,
          }),
        );
        break;
      }
      case 'ARC': {
        const c = toVec(map);
        const r = (Number.parseFloat(map[40]?.[0] ?? '0') || 0) * unitScale;
        const start = Number.parseFloat(map[50]?.[0] ?? '0') || 0;
        const end = Number.parseFloat(map[51]?.[0] ?? '0') || 0;
        objects.push(makeArc(c, r, start, end, unitScale));
        break;
      }
      case 'LWPOLYLINE': {
        const xs = map[10] ?? [];
        const ys = map[20] ?? [];
        const pts: Vec[] = [];
        for (let k = 0; k < Math.min(xs.length, ys.length); k += 1) {
          pts.push({
            x: (Number.parseFloat(xs[k]) || 0) * unitScale,
            y: -(Number.parseFloat(ys[k]) || 0) * unitScale,
          });
        }
        const flags = Number.parseInt(map[70]?.[0] ?? '0');
        objects.push(makePolyline(pts, (flags & 1) !== 0));
        break;
      }
      case 'POLYLINE': {
        const flags = Number.parseInt(map[70]?.[0] ?? '0');
        activePolyline = { points: [], closed: (flags & 1) !== 0 };
        break;
      }
      case 'VERTEX': {
        if (activePolyline) {
          const v = toVec(map);
          activePolyline.points.push({ x: v.x * unitScale, y: -v.y * unitScale });
        }
        break;
      }
      case 'SEQEND': {
        flushPolyline();
        break;
      }
      case 'SPLINE': {
        const pts = splinePoints(map).map((p) => ({ x: p.x * unitScale, y: -p.y * unitScale }));
        if (pts.length >= 2) {
          const flags = Number.parseInt(map[70]?.[0] ?? '0', 10) || 0;
          const endsAtStart = samePoint(pts[0], pts[pts.length - 1]);
          const closed = (flags & 1) !== 0 || endsAtStart;
          // A polygon closes itself: drop the repeated start point.
          objects.push(makePolyline(closed && endsAtStart ? pts.slice(0, -1) : pts, closed));
        }
        break;
      }
      case 'ELLIPSE': {
        const pts = ellipsePoints(map).map((p) => ({ x: p.x * unitScale, y: -p.y * unitScale }));
        if (pts.length >= 2) {
          const start = Number.parseFloat(map[41]?.[0] ?? '0') || 0;
          const end = Number.parseFloat(map[42]?.[0] ?? `${Math.PI * 2}`) || Math.PI * 2;
          const full = Math.abs(Math.abs(end - start) - Math.PI * 2) < 1e-6;
          objects.push(makePolyline(full ? pts.slice(0, -1) : pts, full));
        }
        break;
      }
      case 'TEXT':
      case 'MTEXT': {
        const at = toVec(map);
        const height = (Number.parseFloat(map[40]?.[0] ?? '2.5') || 2.5) * unitScale;
        const content = (map[1]?.[0] ?? '').replace(/\\P/g, '\n');
        objects.push(
          new Textbox(content, {
            left: at.x * unitScale,
            top: -at.y * unitScale,
            fontSize: height,
            width: height * Math.max(4, content.length) * 0.62,
            fontFamily: 'Inter, sans-serif',
            fill: '#000000',
            objectCaching: false,
          }),
        );
        break;
      }
      default:
        break;
    }
    i = j;
  }
  flushPolyline();

  if (objects.length === 0) throw new Error('No supported DXF entities found');

  // Normalise the imported geometry to the positive quadrant.
  let minX = Infinity;
  let minY = Infinity;
  for (const obj of objects) {
    const b = obj.getBoundingRect();
    minX = Math.min(minX, b.left);
    minY = Math.min(minY, b.top);
  }
  if (Number.isFinite(minX) && Number.isFinite(minY)) {
    for (const obj of objects) {
      obj.set({ left: (obj.left ?? 0) - minX, top: (obj.top ?? 0) - minY });
      obj.setCoords();
    }
  }

  if (objects.length === 1) return objects;
  return [new Group(objects)];
}

function makePolyline(points: Vec[], closed: boolean): FabricObject {
  if (points.length < 2) {
    return new Line([0, 0, 0, 0], { fill: 'transparent' });
  }
  if (closed && points.length >= 3) {
    return new Polygon(points, { fill: 'transparent', objectCaching: false });
  }
  return new Polyline(points, { fill: 'transparent', objectCaching: false });
}

function makeArc(
  center: Vec,
  radius: number,
  startDeg: number,
  endDeg: number,
  scale: number,
): FabricObject {
  const steps = Math.max(8, Math.ceil(Math.abs(endDeg - startDeg) / 6));
  const pts: Vec[] = [];
  let end = endDeg;
  if (end < startDeg) end += 360;
  for (let s = 0; s <= steps; s += 1) {
    const a = deg(startDeg + ((end - startDeg) * s) / steps);
    pts.push({
      x: (center.x + Math.cos(a) * radius) * scale,
      y: -(center.y + Math.sin(a) * radius) * scale,
    });
  }
  return new Polyline(pts, { fill: 'transparent', objectCaching: false });
}

function samePoint(a: Vec, b: Vec): boolean {
  return Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

/** Samples per non-empty knot span of a curved spline. */
const SPLINE_SAMPLES = 16;

/**
 * Points along a DXF SPLINE (NURBS): degree 71, knots 40, control points
 * 10/20 and optional weights 41. A spline given only by fit points 11/21 is
 * approximated by a polyline through them. Straight runs are reduced to their
 * end points so a polygon written as a spline stays a few nodes.
 */
export function splinePoints(map: Record<number, string[]>): Vec[] {
  const read = (code: number) => (map[code] ?? []).map((v) => Number.parseFloat(v) || 0);
  const xs = read(10);
  const ys = read(20);
  const control: Vec[] = xs.slice(0, ys.length).map((x, i) => ({ x, y: ys[i] }));
  if (control.length < 2) {
    const fx = read(11);
    const fy = read(21);
    return fx.slice(0, fy.length).map((x, i) => ({ x, y: fy[i] }));
  }
  const degree = Math.max(1, Number.parseInt(map[71]?.[0] ?? '3', 10) || 3);
  let knots = read(40);
  const n = control.length;
  const p = Math.min(degree, n - 1);
  if (knots.length !== n + p + 1) {
    // Missing or inconsistent knots: use a clamped uniform vector.
    knots = [];
    for (let i = 0; i <= n + p; i += 1) knots.push(Math.min(Math.max(i - p, 0), n - p));
  }
  const w = read(41);
  const weights = w.length === n ? w : control.map(() => 1);

  const out: Vec[] = [];
  const tStart = knots[p];
  const tEnd = knots[n];
  for (let span = p; span < n; span += 1) {
    const a = knots[span];
    const b = knots[span + 1];
    if (b - a <= 1e-12) continue;
    const steps = p === 1 ? 1 : SPLINE_SAMPLES;
    for (let s = out.length === 0 ? 0 : 1; s <= steps; s += 1) {
      const t = a + ((b - a) * s) / steps;
      out.push(deBoor(span, Math.min(Math.max(t, tStart), tEnd), p, knots, control, weights));
    }
  }
  return dropCollinear(out);
}

/** De Boor evaluation of a (rational) B-spline at t in [knots[k], knots[k+1]]. */
function deBoor(k: number, t: number, p: number, knots: number[], control: Vec[], weights: number[]): Vec {
  const d: { x: number; y: number; w: number }[] = [];
  for (let j = 0; j <= p; j += 1) {
    const c = control[j + k - p];
    const wt = weights[j + k - p];
    d.push({ x: c.x * wt, y: c.y * wt, w: wt });
  }
  for (let r = 1; r <= p; r += 1) {
    for (let j = p; j >= r; j -= 1) {
      const i = j + k - p;
      const denom = knots[i + p - r + 1] - knots[i];
      const alpha = denom === 0 ? 0 : (t - knots[i]) / denom;
      d[j] = {
        x: (1 - alpha) * d[j - 1].x + alpha * d[j].x,
        y: (1 - alpha) * d[j - 1].y + alpha * d[j].y,
        w: (1 - alpha) * d[j - 1].w + alpha * d[j].w,
      };
    }
  }
  const r = d[p];
  return r.w ? { x: r.x / r.w, y: r.y / r.w } : { x: r.x, y: r.y };
}

/** Remove points lying on the straight line between their neighbours. */
function dropCollinear(points: Vec[], tolerance = 1e-6): Vec[] {
  if (points.length <= 2) return points;
  const out: Vec[] = [points[0]];
  for (let i = 1; i < points.length - 1; i += 1) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    if (samePoint(a, b)) continue;
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const len = Math.hypot(c.x - a.x, c.y - a.y);
    const dot = (b.x - a.x) * (c.x - a.x) + (b.y - a.y) * (c.y - a.y);
    // Keep b unless it sits on segment a–c (not just on its line).
    if (len > 0 && Math.abs(cross) / len <= tolerance && dot >= 0 && dot <= len * len) continue;
    out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Points along a DXF ELLIPSE: centre 10/20, major axis end point 11/21
 * (relative to the centre), minor/major ratio 40, parameters 41 → 42 (radians).
 */
export function ellipsePoints(map: Record<number, string[]>): Vec[] {
  const f = (code: number, fallback: number) => {
    const v = Number.parseFloat(map[code]?.[0] ?? '');
    return Number.isFinite(v) ? v : fallback;
  };
  const cx = f(10, 0);
  const cy = f(20, 0);
  const mx = f(11, 1);
  const my = f(21, 0);
  const ratio = f(40, 1);
  const start = f(41, 0);
  let end = f(42, Math.PI * 2);
  if (end <= start) end += Math.PI * 2;
  const major = Math.hypot(mx, my);
  if (major === 0) return [];
  const ux = mx / major;
  const uy = my / major;
  const minor = major * ratio;
  const steps = Math.max(8, Math.ceil(((end - start) / (Math.PI * 2)) * 96));
  const pts: Vec[] = [];
  for (let s = 0; s <= steps; s += 1) {
    const a = start + ((end - start) * s) / steps;
    const lx = Math.cos(a) * major;
    const ly = Math.sin(a) * minor;
    pts.push({ x: cx + lx * ux - ly * uy, y: cy + lx * uy + ly * ux });
  }
  return pts;
}
