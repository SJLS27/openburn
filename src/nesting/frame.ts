import { multiply, type Affine } from './geometry';
import type { LeftoverMode, NestSheet } from './types';

/**
 * Engines pack toward the top-left of an internal frame and keep the offcut at
 * the right (side mode) or bottom-right (corner mode). The frame is an
 * isometry of the real sheet (flips and/or a transpose) chosen so that the
 * requested offcut lands where the user asked.
 *
 * A part transformed in the internal frame by P maps back to the scene as
 * F⁻¹ · P · F. Conjugating by an isometry never mirrors a part on its own.
 */
export interface Frame {
  /** Scene → internal (mm, sheet top-left at 0,0). */
  toInternal: Affine;
  /** Internal → scene. */
  toScene: Affine;
  /** Internal sheet size (swapped when transposed). */
  width: number;
  height: number;
}

export function frameFor(sheet: NestSheet, leftover: LeftoverMode): Frame {
  let flipX = false;
  let flipY = false;
  let transpose = false;
  if (leftover.kind === 'side') {
    // Internal offcut is on the right.
    if (leftover.side === 'left') flipX = true;
    else if (leftover.side === 'bottom') transpose = true;
    else if (leftover.side === 'top') {
      flipY = true;
      transpose = true;
    }
  } else if (leftover.kind === 'corner') {
    // Internal offcut is bottom-right.
    flipX = leftover.corner === 'topLeft' || leftover.corner === 'bottomLeft';
    flipY = leftover.corner === 'topLeft' || leftover.corner === 'topRight';
  }

  // Scene → sheet-relative, then flips (in sheet size), then transpose.
  let m: Affine = [1, 0, 0, 1, -sheet.x, -sheet.y];
  if (flipX) m = multiply([-1, 0, 0, 1, sheet.width, 0], m);
  if (flipY) m = multiply([1, 0, 0, -1, 0, sheet.height], m);
  if (transpose) m = multiply([0, 1, 1, 0, 0, 0], m);

  return {
    toInternal: m,
    toScene: invert(m),
    width: transpose ? sheet.height : sheet.width,
    height: transpose ? sheet.width : sheet.height,
  };
}

export function invert(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}
