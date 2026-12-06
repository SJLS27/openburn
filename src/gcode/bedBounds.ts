import { mapBedPoint } from './origin';
import type { BedOrigin, JobBounds } from './types';

/**
 * How far a job leaves the bed, in machine coordinates (mm). Machine zero is
 * the configured origin corner, so going past that corner means negative
 * coordinates: a machine without negative travel runs into its frame there,
 * loses steps and offsets the rest of the job.
 */
export interface BedOverflow {
  /** Distance below 0 on each axis (negative machine coordinates). */
  negativeX: number;
  negativeY: number;
  /** Distance beyond the bed size on each axis. */
  overX: number;
  overY: number;
  /** Machine-coordinate extent of the job. */
  machine: JobBounds;
}

/** Overflow of a job's document-space bounds, or null when it stays on the bed. */
export function bedOverflow(
  bounds: JobBounds,
  bed: { width: number; height: number },
  origin: BedOrigin,
  tolerance = 0.01,
): BedOverflow | null {
  const a = mapBedPoint({ x: bounds.minX, y: bounds.minY }, bed, origin);
  const b = mapBedPoint({ x: bounds.maxX, y: bounds.maxY }, bed, origin);
  const machine: JobBounds = {
    minX: Math.min(a.x, b.x),
    minY: Math.min(a.y, b.y),
    maxX: Math.max(a.x, b.x),
    maxY: Math.max(a.y, b.y),
  };
  const over = (v: number) => (v > tolerance ? v : 0);
  const result: BedOverflow = {
    negativeX: over(-machine.minX),
    negativeY: over(-machine.minY),
    overX: over(machine.maxX - bed.width),
    overY: over(machine.maxY - bed.height),
    machine,
  };
  if (!result.negativeX && !result.negativeY && !result.overX && !result.overY) return null;
  return result;
}

export function hasNegativeCoordinates(o: BedOverflow): boolean {
  return o.negativeX > 0 || o.negativeY > 0;
}

/** One sentence per problem, for the warning dialog. */
export function describeOverflow(o: BedOverflow): string[] {
  const mm = (v: number) => `${v.toFixed(1)} mm`;
  const lines: string[] = [];
  if (o.negativeX) lines.push(`X goes down to −${mm(o.negativeX)} (negative coordinates, past the origin).`);
  if (o.negativeY) lines.push(`Y goes down to −${mm(o.negativeY)} (negative coordinates, past the origin).`);
  if (o.overX) lines.push(`X goes ${mm(o.overX)} past the bed width.`);
  if (o.overY) lines.push(`Y goes ${mm(o.overY)} past the bed height.`);
  return lines;
}
