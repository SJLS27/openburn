import { describe, expect, it } from 'vitest';
import { applyNumericSingle, resolveSizePatch, type NumericTarget } from './numeric';

/**
 * Minimal Fabric-like object: a rectangle of `w` x `h` (unscaled), rotated
 * about its centre, with `scaleX`/`scaleY` multipliers.
 */
function makeTarget(w: number, h: number, angle = 0, scale = 1, stroke = 0): NumericTarget & {
  state: { angle: number; scaleX: number; scaleY: number; left: number; top: number };
} {
  const state = { angle, scaleX: scale, scaleY: scale, left: 10, top: 20 };
  const hv = (a: number) => Math.abs(Math.cos((a * Math.PI) / 180));
  const sv = (a: number) => Math.abs(Math.sin((a * Math.PI) / 180));
  const bounds = () => {
    // Uniform (non-scaling) stroke adds to each axis after scaling, like Fabric.
    const ww = w * Math.abs(state.scaleX) + stroke;
    const hh = h * Math.abs(state.scaleY) + stroke;
    const width = ww * hv(state.angle) + hh * sv(state.angle);
    const height = ww * sv(state.angle) + hh * hv(state.angle);
    return { left: state.left, top: state.top, width, height };
  };
  const target: NumericTarget & { state: typeof state } = {
    state,
    get angle() {
      return state.angle;
    },
    setAngle(a: number) {
      state.angle = a;
    },
    getScaledSize: () => ({ x: w, y: h }),
    getStrokeExtra: () => ({ x: stroke, y: stroke }),
    getScale: () => ({ x: state.scaleX, y: state.scaleY }),
    setScale(x: number, y: number) {
      state.scaleX = x;
      state.scaleY = y;
    },
    getBounds: bounds,
    move(dx: number, dy: number) {
      state.left += dx;
      state.top += dy;
    },
    syncCoords: () => {},
  };
  return target;
}

describe('workspace/numeric', () => {
  it('sets the bounding box width and height exactly', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { width: 200, height: 100 }, { lockAspect: false });
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(200, 6);
    expect(b.height).toBeCloseTo(100, 6);
  });

  it('moves the top-left corner (X/Y)', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { x: 100, y: 200 }, { lockAspect: false });
    const b = t.getBounds();
    expect(b.left).toBeCloseTo(100, 6);
    expect(b.top).toBeCloseTo(200, 6);
  });

  it('scales a rotated object so the box is exact', () => {
    const t = makeTarget(100, 50, 30);
    applyNumericSingle(t, { width: 180, height: 140 }, { lockAspect: false });
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(180, 5);
    expect(b.height).toBeCloseTo(140, 5);
  });

  it('keeps the ratio when the lock is on', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { width: 300 }, { lockAspect: true });
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(300, 6);
    expect(b.height).toBeCloseTo(150, 6);
  });

  it('derives the width from a height edit when locked', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { height: 25 }, { lockAspect: true });
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(50, 6);
    expect(b.height).toBeCloseTo(25, 6);
  });

  it('does not touch the ratio when the lock is off', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { width: 300 }, { lockAspect: false });
    const b = t.getBounds();
    expect(b.height).toBeCloseTo(50, 6);
  });

  it('rotates and keeps the edited size', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { angle: 90, width: 60, height: 120 }, { lockAspect: false });
    expect(t.angle).toBe(90);
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(60, 5);
    expect(b.height).toBeCloseTo(120, 5);
  });

  it('returns the patch unchanged when no size is present', () => {
    const patch = { x: 1, angle: 10 };
    expect(resolveSizePatch({ width: 10, height: 10 }, patch, true)).toBe(patch);
  });

  it('never produces negative sizes', () => {
    const resolved = resolveSizePatch({ width: 100, height: 50 }, { width: -50 }, true);
    expect(resolved.width).toBe(50);
    expect(resolved.height).toBeCloseTo(25, 6);
  });

  it('clamps zero sizes to a positive minimum', () => {
    const resolved = resolveSizePatch({ width: 100, height: 50 }, { height: 0 }, true);
    expect(resolved.height!).toBeGreaterThan(0);
    expect(resolved.width!).toBeGreaterThan(0);
  });

  it('solves absolute scale, not scale multiplied by the current scale', () => {
    // Regression: an object already at scale 2 used to double the error (400x200
    // instead of 200x100) because solution.scale was applied on top of scale.
    const t = makeTarget(100, 50, 0, 2);
    applyNumericSingle(t, { width: 200, height: 100 }, { lockAspect: false });
    expect(t.state.scaleX).toBeCloseTo(2, 6);
    expect(t.state.scaleY).toBeCloseTo(2, 6);
    expect(t.getBounds().width).toBeCloseTo(200, 6);
    expect(t.getBounds().height).toBeCloseTo(100, 6);
  });

  it('is idempotent when the same size is applied again (blur after commit)', () => {
    const t = makeTarget(100, 50);
    applyNumericSingle(t, { width: 200 }, { lockAspect: true });
    applyNumericSingle(t, { width: 200 }, { lockAspect: true });
    applyNumericSingle(t, { height: 100 }, { lockAspect: true });
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(200, 6);
    expect(b.height).toBeCloseTo(100, 6);
  });

  it('resizes a scaled object from its current size', () => {
    const t = makeTarget(100, 50, 0, 2); // currently 200x100
    applyNumericSingle(t, { width: 300 }, { lockAspect: true });
    expect(t.getBounds().width).toBeCloseTo(300, 6);
    expect(t.getBounds().height).toBeCloseTo(150, 6);

    applyNumericSingle(t, { height: 60 }, { lockAspect: false });
    expect(t.getBounds().width).toBeCloseTo(300, 6);
    expect(t.getBounds().height).toBeCloseTo(60, 6);
  });

  it('solves a rotated object starting from a non-unit scale', () => {
    const t = makeTarget(100, 50, 30, 1.7);
    applyNumericSingle(t, { width: 180, height: 140 }, { lockAspect: false });
    expect(t.state.scaleX).toBeGreaterThan(0);
    expect(t.state.scaleY).toBeGreaterThan(0);
    const b = t.getBounds();
    expect(b.width).toBeCloseTo(180, 5);
    expect(b.height).toBeCloseTo(140, 5);
  });

  it('never flips or explodes a rotated object on an unreachable free stretch', () => {
    const t = makeTarget(100, 50, 30, 1);
    applyNumericSingle(t, { width: 200 }, { lockAspect: false });
    expect(t.state.scaleX).toBeGreaterThan(0);
    expect(t.state.scaleY).toBeGreaterThan(0);
    // Uniform fallback keeps the edited axis exact.
    expect(t.getBounds().width).toBeCloseTo(200, 5);

    const t45 = makeTarget(100, 50, 45, 1);
    applyNumericSingle(t45, { width: 300 }, { lockAspect: false });
    expect(t45.state.scaleX).toBeGreaterThan(0);
    expect(t45.state.scaleY).toBeGreaterThan(0);
    expect(t45.getBounds().width).toBeCloseTo(300, 5);
  });

  it('lands on the requested outer box when uniform stroke adds width', () => {
    const t = makeTarget(100, 50, 0, 2, 1); // bounds are 201x101 with stroke
    expect(t.getBounds().width).toBeCloseTo(201, 6);
    applyNumericSingle(t, { width: 200, height: 100 }, { lockAspect: false });
    expect(t.getBounds().width).toBeCloseTo(200, 6);
    expect(t.getBounds().height).toBeCloseTo(100, 6);
  });

  it('preserves flip orientation when resizing a flipped object', () => {
    const t = makeTarget(100, 50, 0, 1);
    t.state.scaleX = -1.5; // bounds are 150x50 (ratio 3:1), flipped horizontally
    applyNumericSingle(t, { width: 200 }, { lockAspect: true });
    expect(t.state.scaleX).toBeCloseTo(-2, 6); // still negative (flipped)
    expect(t.state.scaleY).toBeCloseTo(4 / 3, 6); // 66.67 high to keep 3:1
    expect(t.getBounds().width).toBeCloseTo(200, 6);
    expect(t.getBounds().height).toBeCloseTo(200 / 3, 6);
  });
});
