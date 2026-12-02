/**
 * Fabric objects → nesting parts.
 *
 * Each top-level object (usually a group) is one rigid part. Its leaves are
 * read straight from Fabric's own geometry (path commands, polygon points,
 * rect/ellipse sizes) with their absolute transform, and curves are flattened
 * in scene millimetres.
 *
 * The cut silhouette is the set of closed contours on the part's cut layer,
 * taken as the layer of its largest closed contour. Inner contours on that
 * layer are through holes (other parts may nest inside); closed shapes on any
 * other layer (engravings) are filled solid so nothing is ever placed on them.
 */
import type { FabricObject, TMat2D } from 'fabric';
import { util } from 'fabric';
import { signedArea } from './geometry';
import type { NestPart, Pt, Ring } from './types';

/** Max chord deviation when flattening curves, mm. */
const FLATTEN_TOLERANCE = 0.05;

interface Leaf {
  layerId: string | undefined;
  closed: Ring[];
  open: Pt[][];
  text: boolean;
}

export interface ExtractOptions {
  /** Parts holding text are never mirrored (readable text stays readable). */
  keepTextUnmirrored: boolean;
}

type AnyObject = FabricObject & {
  layerId?: string;
  path?: (string | number)[][];
  points?: Pt[];
  pathOffset?: Pt;
  rx?: number;
  ry?: number;
  radius?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  calcLinePoints?: () => { x1: number; y1: number; x2: number; y2: number };
  getObjects?: () => FabricObject[];
};

function isGroup(obj: AnyObject): boolean {
  return typeof obj.getObjects === 'function' && /group|activeselection/i.test(obj.type ?? '');
}

function isText(obj: AnyObject): boolean {
  return /text/i.test(obj.type ?? '');
}

function transform(m: TMat2D, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

function curveSteps(points: Pt[]): number {
  let len = 0;
  for (let i = 1; i < points.length; i += 1) {
    len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  // A chord of length s on radius r deviates s²/8r; this keeps it tiny for
  // the radii found in laser parts without exploding the vertex count.
  return Math.max(2, Math.min(64, Math.ceil(Math.sqrt(len / FLATTEN_TOLERANCE))));
}

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, out: Pt[]): void {
  const n = curveSteps([p0, p1, p2, p3]);
  for (let i = 1; i <= n; i += 1) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
}

function quadratic(p0: Pt, p1: Pt, p2: Pt, out: Pt[]): void {
  const n = curveSteps([p0, p1, p2]);
  for (let i = 1; i <= n; i += 1) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    });
  }
}

function samePoint(a: Pt, b: Pt): boolean {
  return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;
}

function pushPolyline(leaf: Leaf, points: Pt[], closed: boolean): void {
  if (points.length === 0) return;
  if (closed || (points.length > 2 && samePoint(points[0], points[points.length - 1]))) {
    const ring = samePoint(points[0], points[points.length - 1]) ? points.slice(0, -1) : points;
    if (ring.length >= 3) {
      leaf.closed.push(ring);
      return;
    }
  }
  leaf.open.push(points);
}

function pathLeaf(obj: AnyObject, m: TMat2D, leaf: Leaf): void {
  const off = obj.pathOffset ?? { x: 0, y: 0 };
  const at = (x: number, y: number) => transform(m, { x: x - off.x, y: y - off.y });
  let current: Pt[] = [];
  let pen: Pt = { x: 0, y: 0 };
  let start: Pt = pen;
  for (const cmd of obj.path ?? []) {
    const op = String(cmd[0]);
    const n = cmd.slice(1).map(Number);
    switch (op) {
      case 'M':
        pushPolyline(leaf, current, false);
        pen = at(n[0], n[1]);
        start = pen;
        current = [pen];
        break;
      case 'L':
        pen = at(n[0], n[1]);
        current.push(pen);
        break;
      case 'C': {
        const p3 = at(n[4], n[5]);
        cubic(pen, at(n[0], n[1]), at(n[2], n[3]), p3, current);
        pen = p3;
        break;
      }
      case 'Q': {
        const p2 = at(n[2], n[3]);
        quadratic(pen, at(n[0], n[1]), p2, current);
        pen = p2;
        break;
      }
      case 'Z':
      case 'z':
        pushPolyline(leaf, current, true);
        current = [];
        pen = start;
        break;
      default:
        break;
    }
  }
  pushPolyline(leaf, current, false);
}

function ellipseRing(m: TMat2D, rx: number, ry: number): Ring {
  const pts: Ring = [];
  const n = 64;
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n;
    pts.push(transform(m, { x: rx * Math.cos(a), y: ry * Math.sin(a) }));
  }
  return pts;
}

/** Scene-space corners of the object's own (untransformed) box. */
function boxRing(obj: AnyObject, m: TMat2D): Ring {
  const w = (obj.width ?? 0) / 2;
  const h = (obj.height ?? 0) / 2;
  return [
    transform(m, { x: -w, y: -h }),
    transform(m, { x: w, y: -h }),
    transform(m, { x: w, y: h }),
    transform(m, { x: -w, y: h }),
  ];
}

type TextLike = AnyObject & {
  textLines?: unknown[];
  getLineWidth?: (i: number) => number;
  getHeightOfLine?: (i: number) => number;
  _getLineLeftOffset?: (i: number) => number;
};

/**
 * Scene-space box around the text actually drawn: a text box is often much
 * wider than its glyphs (a single "A" in a 10 mm wide box).
 */
function textRing(obj: TextLike, m: TMat2D): Ring {
  try {
    const lines = obj.textLines?.length ?? 0;
    if (lines > 0 && obj.getLineWidth && obj.getHeightOfLine && obj._getLineLeftOffset) {
      const w = obj.width ?? 0;
      const h = obj.height ?? 0;
      let minX = Infinity;
      let maxX = -Infinity;
      let textH = 0;
      for (let i = 0; i < lines; i += 1) {
        const left = -w / 2 + obj._getLineLeftOffset(i);
        const lw = obj.getLineWidth(i);
        if (lw > 0) {
          minX = Math.min(minX, left);
          maxX = Math.max(maxX, left + lw);
        }
        textH += obj.getHeightOfLine(i);
      }
      if (Number.isFinite(minX) && maxX > minX) {
        const top = -h / 2;
        const bottom = top + Math.min(h, textH);
        return [
          transform(m, { x: minX, y: top }),
          transform(m, { x: maxX, y: top }),
          transform(m, { x: maxX, y: bottom }),
          transform(m, { x: minX, y: bottom }),
        ];
      }
    }
  } catch {
    /* fall back to the whole box */
  }
  return boxRing(obj, m);
}

function collectLeaves(obj: AnyObject, inheritedLayer: string | undefined, out: Leaf[]): void {
  const layerId = obj.layerId ?? inheritedLayer;
  if (isGroup(obj)) {
    for (const child of obj.getObjects!()) collectLeaves(child as AnyObject, layerId, out);
    return;
  }
  const m = obj.calcTransformMatrix();
  const leaf: Leaf = { layerId, closed: [], open: [], text: isText(obj) };
  const type = (obj.type ?? '').toLowerCase();
  if (leaf.text) {
    leaf.closed.push(textRing(obj as TextLike, m));
  } else if (Array.isArray(obj.path)) {
    pathLeaf(obj, m, leaf);
  } else if (Array.isArray(obj.points) && (type === 'polygon' || type === 'polyline')) {
    const off = obj.pathOffset ?? { x: 0, y: 0 };
    const pts = obj.points.map((p) => transform(m, { x: p.x - off.x, y: p.y - off.y }));
    pushPolyline(leaf, pts, type === 'polygon');
  } else if (type === 'line' && obj.calcLinePoints) {
    const l = obj.calcLinePoints();
    leaf.open.push([transform(m, { x: l.x1, y: l.y1 }), transform(m, { x: l.x2, y: l.y2 })]);
  } else if (type === 'circle') {
    leaf.closed.push(ellipseRing(m, obj.radius ?? 0, obj.radius ?? 0));
  } else if (type === 'ellipse') {
    leaf.closed.push(ellipseRing(m, obj.rx ?? 0, obj.ry ?? 0));
  } else {
    // Rect, image and anything else: its box.
    leaf.closed.push(boxRing(obj, m));
  }
  out.push(leaf);
}

/** Build one nesting part from a top-level canvas object. */
export function partFromObject(obj: FabricObject, id: string, options: ExtractOptions): NestPart | null {
  const leaves: Leaf[] = [];
  collectLeaves(obj as AnyObject, undefined, leaves);

  let cutLayer: string | undefined;
  let bestArea = 0;
  for (const leaf of leaves) {
    if (leaf.text) continue;
    for (const ring of leaf.closed) {
      const a = Math.abs(signedArea(ring));
      if (a > bestArea) {
        bestArea = a;
        cutLayer = leaf.layerId;
      }
    }
  }

  const part: NestPart = { id, rings: [], solids: [], lines: [], canMirror: true, quantity: 1 };
  let hasText = false;
  for (const leaf of leaves) {
    if (leaf.text) hasText = true;
    const isCut = bestArea > 0 && !leaf.text && leaf.layerId === cutLayer;
    for (const ring of leaf.closed) (isCut ? part.rings : part.solids).push(ring);
    part.lines.push(...leaf.open);
  }
  if (part.rings.length === 0 && part.solids.length === 0 && part.lines.length === 0) return null;
  part.canMirror = !(hasText && options.keepTextUnmirrored);
  return part;
}

/**
 * Apply a rigid scene-space transform (mirror/rotation + translation) to a
 * top-level object, on top of its current transform.
 */
export function applySceneTransform(obj: FabricObject, m: TMat2D): void {
  const next = util.multiplyTransformMatrices(m, obj.calcTransformMatrix());
  util.applyTransformToObject(obj, next);
  obj.setCoords();
}
