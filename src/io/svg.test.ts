// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isAbsoluteLength, prepareSvgForImport } from './svg';

const svg = (attrs: string) => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="10" height="10"/></svg>`;

describe('io/svg prepareSvgForImport', () => {
  it('derives the exact scale from a physical size and the viewBox (CorelDRAW: 1 unit = 0.01 mm)', () => {
    const prep = prepareSvgForImport(svg('width="866.422mm" height="342.547mm" viewBox="0 0 86642.22 34254.72"'));
    // The file itself rounds 866.422 mm / 86642.22 units.
    expect(prep.mmPerUnit).toBeCloseTo(0.01, 6);
  });

  it('handles cm, inches and points', () => {
    expect(prepareSvgForImport(svg('width="10cm" height="5cm" viewBox="0 0 100 50"')).mmPerUnit).toBeCloseTo(1, 9);
    expect(prepareSvgForImport(svg('width="2in" height="1in" viewBox="0 0 200 100"')).mmPerUnit).toBeCloseTo(0.254, 9);
    expect(prepareSvgForImport(svg('width="72pt" height="72pt" viewBox="0 0 72 72"')).mmPerUnit).toBeCloseTo(25.4 / 72, 9);
  });

  it('uses CSS pixels for user units when a physical size has no viewBox', () => {
    expect(prepareSvgForImport(svg('width="100mm" height="50mm"')).mmPerUnit).toBeCloseTo(25.4 / 96, 9);
  });

  it('reads a size given in the style attribute', () => {
    expect(prepareSvgForImport(svg('style="width:200mm;height:100mm" viewBox="0 0 2000 1000"')).mmPerUnit).toBeCloseTo(0.1, 9);
  });

  it('has no physical scale for unitless or pixel sizes', () => {
    expect(prepareSvgForImport(svg('width="500" height="300" viewBox="0 0 500 300"')).mmPerUnit).toBeNull();
    expect(prepareSvgForImport(svg('width="500px" height="300px"')).mmPerUnit).toBeNull();
    expect(prepareSvgForImport(svg('viewBox="0 0 500 300"')).mmPerUnit).toBeNull();
    expect(prepareSvgForImport(svg('width="100%" height="100%" viewBox="0 0 10 10"')).mmPerUnit).toBeNull();
  });

  it('recognises physical lengths', () => {
    expect(isAbsoluteLength('12.5mm')).toBe(true);
    expect(isAbsoluteLength(' 3in ')).toBe(true);
    expect(isAbsoluteLength('12px')).toBe(false);
    expect(isAbsoluteLength('12')).toBe(false);
    expect(isAbsoluteLength(null)).toBe(false);
  });
});
