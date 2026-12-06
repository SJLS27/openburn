import path from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createTestProfile, dismissWelcome, launchEnv, removeTestProfile } from './helpers';

const repoRoot = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
const profile = createTestProfile();

type Ws = {
  snapshotDocument: () => { canvas: { objects: unknown[] }; layers: { id: string }[] };
  applyRecoveredDocument: (doc: unknown, path: string | null) => Promise<boolean>;
  generateJob: (sel: boolean) => Promise<{ segments: { kind: string }[] }>;
  canvas: {
    getObjects: () => { isAuxiliary?: boolean }[];
    viewportTransform: number[];
    upperCanvasEl: HTMLCanvasElement;
  };
};

/** Screen position of a scene point (mm). */
async function toScreen(x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([x, y]) => {
      const c = (window as unknown as { __openburn: Ws }).__openburn.canvas;
      const v = c.viewportTransform;
      const r = c.upperCanvasEl.getBoundingClientRect();
      return { x: r.left + v[0] * x + v[4], y: r.top + v[3] * y + v[5] };
    },
    [x, y],
  );
}

const statusText = () => page.evaluate(() => document.body.innerText);
const auxCount = () =>
  page.evaluate(() => (window as unknown as { __openburn: Ws }).__openburn.canvas.getObjects().filter((o) => o.isAuxiliary).length);

test.beforeAll(async () => {
  app = await electron.launch({ args: [repoRoot, '--no-sandbox'], env: launchEnv(profile) });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await dismissWelcome(page);
  await page.waitForFunction(() => !!(window as unknown as { __openburn?: unknown }).__openburn);
  await page.evaluate(async () => {
    const ws = (window as unknown as { __openburn: Ws }).__openburn;
    const doc = ws.snapshotDocument();
    doc.canvas.objects = [
      { type: 'Rect', version: '6.5.1', left: 50, top: 50, width: 40, height: 20, fill: null, stroke: '#ff0000', strokeWidth: 0, layerId: doc.layers[0].id },
    ];
    await ws.applyRecoveredDocument(doc, null);
  });
});

test.afterAll(async () => {
  await app?.close();
  removeTestProfile(profile);
});

test('measures between snapped corners and keeps the result on screen', async () => {
  await page.locator('canvas.upper-canvas').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('m');
  // Aim a few pixels off both corners: the measure snaps onto them.
  const a = await toScreen(50, 50);
  const b = await toScreen(90, 70);
  await page.mouse.move(a.x + 3, a.y - 2);
  await page.mouse.down();
  await page.mouse.move(b.x - 2, b.y + 3, { steps: 6 });
  await page.mouse.up();
  await expect.poll(statusText).toMatch(/Measure: 44\.72 mm · ΔX 40\.00 · ΔY 20\.00/);
  expect(await auxCount()).toBeGreaterThan(0);
  // Measuring never moves or selects the shape it measures.
  const rect = await page.evaluate(() => {
    const o = (window as unknown as { __openburn: { canvas: { getObjects: () => { left: number; top: number }[]; getActiveObjects: () => unknown[] } } }).__openburn.canvas;
    return { left: o.getObjects()[0].left, top: o.getObjects()[0].top, selected: o.getActiveObjects().length };
  });
  expect(rect).toEqual({ left: 50, top: 50, selected: 0 });
});

test('the measurement is never saved nor cut', async () => {
  const saved = await page.evaluate(() => (window as unknown as { __openburn: Ws }).__openburn.snapshotDocument().canvas.objects.length);
  expect(saved).toBe(1);
  const cuts = await page.evaluate(async () => {
    const plan = await (window as unknown as { __openburn: Ws }).__openburn.generateJob(false);
    return plan.segments.filter((s) => s.kind === 'cut').length;
  });
  expect(cuts).toBe(1);
});

test('a click on a shape gives its size, cut length and area; Escape clears it', async () => {
  const edge = await toScreen(70, 50);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(statusText).toMatch(/Shape: 40\.00 × 20\.00 mm · perimeter 120\.00 mm · area 800\.0 mm²/);
  await page.keyboard.press('Escape');
  await expect.poll(auxCount).toBe(0);
});
