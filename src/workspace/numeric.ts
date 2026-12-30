import { boundingBoxScale, rotatedExtent } from './transform';

/**
 * Port of the bits of a Fabric object the numeric size editor needs. Keeping
 * this narrow lets the size/position logic be unit-tested without a canvas.
 */
export interface NumericTarget {
  /** Current rotation in degrees. */
  get angle(): number;
  setAngle(angle: number): void;
  /** Local size at scale 1, excluding post-scale stroke (see getStrokeExtra). */
  getScaledSize(): { x: number; y: number };
  /**
   * Extra local width/height added after scaling (uniform hairline stroke).
   * Zero when stroke scales with the object or there is no stroke.
   */
  getStrokeExtra?(): { x: number; y: number };
  getScale(): { x: number; y: number };
  setScale(x: number, y: number): void;
  /** Axis-aligned bounds with the current transform. */
  getBounds(): { left: number; top: number; width: number; height: number };
  /** Translate in scene units. */
  move(dx: number, dy: number): void;
  syncCoords(): void;
}

export interface NumericPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  angle?: number;
}

export interface NumericOptions {
  /** Proportional scaling (the W/H lock); stretch is then skipped. */
  lockAspect: boolean;
}

/** Smallest size (mm) accepted from numeric fields. */
export const MIN_SIZE = 0.01;

function sanitizeSize(value: number): number {
  return Number.isFinite(value) ? Math.max(MIN_SIZE, Math.abs(value)) : MIN_SIZE;
}

/**
 * Resolve the W/H part of a patch according to the aspect lock. With the lock
 * on, the edited axis wins and the other follows the current bounding-box
 * ratio; when both are present the width wins. Sizes are kept positive.
 */
export function resolveSizePatch(
  box: { width: number; height: number },
  patch: NumericPatch,
  lockAspect: boolean,
): NumericPatch {
  if (patch.width === undefined && patch.height === undefined) return patch;
  const result: NumericPatch = { ...patch };
  if (patch.width !== undefined) result.width = sanitizeSize(patch.width);
  if (patch.height !== undefined) result.height = sanitizeSize(patch.height);

  if (!lockAspect) return result;
  if (box.width <= 1e-9 || box.height <= 1e-9) return result;
  const ratio = box.width / box.height;
  if (patch.width === undefined) {
    result.width = sanitizeSize((result.height as number) * ratio);
  } else if (result.width !== undefined) {
    result.height = sanitizeSize(result.width / ratio);
  }
  return result;
}

/**
 * Apply a numeric patch to one object so its axis-aligned bounding box ends up
 * at the requested X/Y and W/H, keeping its rotation. Scaling is solved so the
 * box is exact even when the object is rotated.
 */
export function applyNumericSingle(
  target: NumericTarget,
  patch: NumericPatch,
  options: NumericOptions,
): void {
  target.syncCoords();
  const bounds = target.getBounds();
  const resolved = resolveSizePatch(
    { width: bounds.width, height: bounds.height },
    patch,
    options.lockAspect,
  );

  if (resolved.angle !== undefined) target.setAngle(resolved.angle);
  const angle = target.angle;

  if (resolved.width !== undefined || resolved.height !== undefined) {
    const size = target.getScaledSize();
    const scale = target.getScale();
    const extra = target.getStrokeExtra?.() ?? { x: 0, y: 0 };
    const localSize = { width: Math.max(1e-6, size.x), height: Math.max(1e-6, size.y) };
    const innerCurrent = rotatedExtent(
      (localSize.width * Math.abs(scale.x)) / 2,
      (localSize.height * Math.abs(scale.y)) / 2,
      angle,
    );
    const strokeBox = rotatedExtent(extra.x / 2, extra.y / 2, angle);
    const currentWidth = innerCurrent.halfWidth * 2 + strokeBox.halfWidth * 2;
    const currentHeight = innerCurrent.halfHeight * 2 + strokeBox.halfHeight * 2;
    // Target and current include stroke, matching getBounds() (and the W/H
    // fields); solve the inner geometry box so the final box lands on target.
    const targetBox = {
      width: Math.max(MIN_SIZE, (resolved.width ?? currentWidth) - strokeBox.halfWidth * 2),
      height: Math.max(MIN_SIZE, (resolved.height ?? currentHeight) - strokeBox.halfHeight * 2),
    };
    const solution = boundingBoxScale(localSize, angle, targetBox);
    // boundingBoxScale returns absolute scale factors relative to localSize
    // (scale 1), not multipliers on the current scale. Near 45° it falls back
    // to a rough uniform scale, so verify the solution before trusting it.
    const achieved = rotatedExtent(
      (localSize.width * solution.scaleX) / 2,
      (localSize.height * solution.scaleY) / 2,
      angle,
    );
    const matchesTarget =
      Math.abs(achieved.halfWidth * 2 - targetBox.width) <= targetBox.width * 1e-6 &&
      Math.abs(achieved.halfHeight * 2 - targetBox.height) <= targetBox.height * 1e-6;
    const valid =
      Number.isFinite(solution.scaleX) &&
      Number.isFinite(solution.scaleY) &&
      solution.scaleX > 0 &&
      solution.scaleY > 0 &&
      matchesTarget;

    if (valid) {
      target.setScale(
        (scale.x < 0 ? -1 : 1) * solution.scaleX,
        (scale.y < 0 ? -1 : 1) * solution.scaleY,
      );
    } else {
      // A rotated box cannot always reach an arbitrary W/H with positive local
      // scales (e.g. stretching only W near 45°). Fall back to uniform scaling
      // on the edited axis so the size never flips or explodes.
      const span = resolved.width !== undefined ? currentWidth : currentHeight;
      const wanted = resolved.width !== undefined
        ? targetBox.width + strokeBox.halfWidth * 2
        : targetBox.height + strokeBox.halfHeight * 2;
      const factor = span > 1e-9 ? wanted / span : 1;
      const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
      target.setScale((scale.x || 1) * safeFactor, (scale.y || 1) * safeFactor);
    }
  }

  if (resolved.x !== undefined || resolved.y !== undefined) {
    target.syncCoords();
    const rect = target.getBounds();
    target.move((resolved.x ?? rect.left) - rect.left, (resolved.y ?? rect.top) - rect.top);
  }
  target.syncCoords();
}
