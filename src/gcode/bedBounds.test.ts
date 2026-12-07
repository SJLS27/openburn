// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { bedOverflow, describeOverflow, hasNegativeCoordinates } from './bedBounds';

const BED = { width: 400, height: 300 };

describe('gcode/bedBounds', () => {
  it('accepts a job inside the bed, edges included', () => {
    expect(bedOverflow({ minX: 0, minY: 0, maxX: 400, maxY: 300 }, BED, 'bottom-left')).toBeNull();
    expect(bedOverflow({ minX: 10, minY: 10, maxX: 20, maxY: 20 }, BED, 'top-right')).toBeNull();
  });

  it('reports negative X past the left edge with a left-side origin', () => {
    const o = bedOverflow({ minX: -5, minY: 10, maxX: 50, maxY: 60 }, BED, 'bottom-left')!;
    expect(o.negativeX).toBeCloseTo(5, 9);
    expect(o.overX).toBe(0);
    expect(hasNegativeCoordinates(o)).toBe(true);
  });

  it('maps the bottom edge to negative Y for a bottom origin (document Y points down)', () => {
    // 20 mm below the bed in the document = machine Y of -20 for bottom-left.
    const o = bedOverflow({ minX: 10, minY: 250, maxX: 50, maxY: 320 }, BED, 'bottom-left')!;
    expect(o.negativeY).toBeCloseTo(20, 9);
    expect(o.overY).toBe(0);
    // With a top origin the same overflow is past the bed height instead.
    const top = bedOverflow({ minX: 10, minY: 250, maxX: 50, maxY: 320 }, BED, 'top-left')!;
    expect(top.negativeY).toBe(0);
    expect(top.overY).toBeCloseTo(20, 9);
    expect(hasNegativeCoordinates(top)).toBe(false);
  });

  it('mirrors X for a right-side origin', () => {
    const o = bedOverflow({ minX: 390, minY: 10, maxX: 415, maxY: 20 }, BED, 'top-right')!;
    expect(o.negativeX).toBeCloseTo(15, 9);
    expect(o.machine.minX).toBeCloseTo(-15, 9);
  });

  it('describes each problem', () => {
    const o = bedOverflow({ minX: -3, minY: -2, maxX: 410, maxY: 280 }, BED, 'top-left')!;
    const text = describeOverflow(o).join(' ');
    expect(text).toMatch(/X goes down to −3\.0 mm/);
    expect(text).toMatch(/Y goes down to −2\.0 mm/);
    expect(text).toMatch(/X goes 10\.0 mm past the bed width/);
  });
});
