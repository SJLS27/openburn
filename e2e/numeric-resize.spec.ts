import path from 'node:path';
import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import {
  createTestProfile,
  dismissWelcome,
  launchEnv,
  removeTestProfile,
} from './helpers';

/**
 * End-to-end regression tests for numeric W/H resizing and the aspect lock.
 *
 * Regression covered: editing W or H on a shape that had been scaled with the
 * handles multiplied its current scale by the target scale a second time, and
 * merely focusing/blurring the W/H fields committed rounded values and grew or
 * shrank the shape on every focus hop. The toolbar lock and the Shape
 * Properties lock were also two separate states that fought each other.
 */

const repoRoot = path.resolve(__dirname, '..');

type Bounds = { left: number; top: number; width: number; height: number };

type Controller = {
  canvas: {
    getObjects: () => unknown[];
    getActiveObjects: () => unknown[];
    getZoom: () => number;
    viewportTransform: number[];
  };
  newDocument: () => void;
};

let app: ElectronApplication;
let page: Page;
const profile = createTestProfile();

test.beforeAll(async () => {
  app = await electron.launch({
    args: [repoRoot, '--no-sandbox'],
    env: launchEnv(profile),
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await dismissWelcome(page);
});

test.afterAll(async () => {
  if (!app) return;
  // Avoid a native "unsaved changes" prompt blocking shutdown on a dirty doc.
  await app
    .evaluate(({ app: electronApp }) => electronApp.exit(0))
    .catch(() => undefined);
  removeTestProfile(profile);
});

async function toClient(x: number, y: number): Promise<{ x: number; y: number }> {
  const box = await page.locator('.fabric-host canvas').first().boundingBox();
  if (!box) throw new Error('canvas is not visible');
  const { zoom, vpt } = await page.evaluate(() => {
    const c = (window as unknown as { __openburn: Controller }).__openburn;
    return { zoom: c.canvas.getZoom(), vpt: c.canvas.viewportTransform };
  });
  return { x: box.x + x * zoom + vpt[4], y: box.y + y * zoom + vpt[5] };
}

async function activeBounds(): Promise<Bounds> {
  return page.evaluate(() => {
    const c = (window as unknown as { __openburn: Controller }).__openburn;
    const active = c.canvas.getActiveObjects()[0] as
      | { setCoords: () => void; getBoundingRect: () => Bounds }
      | undefined;
    if (!active) throw new Error('no active object');
    active.setCoords();
    return active.getBoundingRect();
  });
}

async function activeScale(): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const c = (window as unknown as { __openburn: Controller }).__openburn;
    const active = c.canvas.getActiveObjects()[0] as
      | { scaleX: number; scaleY: number }
      | undefined;
    if (!active) throw new Error('no active object');
    return { x: active.scaleX, y: active.scaleY };
  });
}

const panelInputs = () => page.locator('#panel-shape input');
const panelW = () => panelInputs().nth(2);
const panelH = () => panelInputs().nth(3);
const toolbarGroup = () =>
  page.locator('.tb-group').filter({ has: page.locator('button[aria-label="Lock aspect ratio"]') });
const toolbarW = () => toolbarGroup().locator('input.input.tiny').nth(2);
const toolbarH = () => toolbarGroup().locator('input.input.tiny').nth(3);
const panelLock = () => page.locator('#panel-shape button[aria-label="Lock aspect ratio"]');
const toolbarLock = () => page.locator('.tb-group button[aria-label="Lock aspect ratio"]');

async function setLock(locked: boolean): Promise<void> {
  const pressed = (await panelLock().getAttribute('aria-pressed')) === 'true';
  if (pressed !== locked) await panelLock().click();
  await expect(panelLock()).toHaveAttribute('aria-pressed', String(locked));
}

/** Draw a fresh 100 x 50 mm rectangle from (50, 50) to (150, 100) and select it. */
async function drawAndSelectRect(): Promise<void> {
  await page.evaluate(() => (window as unknown as { __openburn: Controller }).__openburn.newDocument());
  await dismissWelcome(page);
  await page.keyboard.press('s');
  await page.keyboard.press('r');
  await expect(page.locator('button[title="Rectangle (R)"]')).toHaveClass(/active/);

  const from = await toClient(50, 50);
  const to = await toClient(150, 100);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await page.keyboard.press('s');

  // Click the top edge (transparent fill is only pickable on its stroke).
  const edge = await toClient(100, 50);
  await page.mouse.click(edge.x, edge.y);
  await expect.poll(async () => panelW().isEnabled()).toBe(true);
}

async function fillField(locator: ReturnType<typeof panelW>, value: string): Promise<void> {
  await locator.click();
  await locator.fill(value);
  await locator.press('Enter');
}

test('numeric W/H lands on the exact size and ignores focus/blur without edits', async () => {
  await drawAndSelectRect();
  await setLock(false);

  const initial = await activeBounds();

  // Hop between W and H without editing: nothing may resize.
  await panelW().click();
  await panelH().click();
  await panelW().click();
  await panelInputs().nth(0).click(); // X
  let b = await activeBounds();
  expect(b.width).toBeCloseTo(initial.width, 1);
  expect(b.height).toBeCloseTo(initial.height, 1);

  // Stretch width to 200 mm; height stays put.
  await fillField(panelW(), '200');
  b = await activeBounds();
  expect(b.width).toBeCloseTo(200, 1);
  expect(b.height).toBeCloseTo(initial.height, 1);

  // Revisiting W/H afterwards must not multiply or nudge the size again.
  for (let i = 0; i < 3; i++) {
    await panelW().click();
    await panelH().click();
    await panelW().press('Enter');
  }
  b = await activeBounds();
  expect(b.width).toBeCloseTo(200, 1);
  expect(b.height).toBeCloseTo(initial.height, 1);

  // Height-only edit keeps the current width.
  await fillField(panelH(), '90');
  b = await activeBounds();
  expect(b.width).toBeCloseTo(200, 1);
  expect(b.height).toBeCloseTo(90, 1);
});

test('numeric W is absolute even after scaling the shape with the mouse', async () => {
  await drawAndSelectRect();
  await setLock(false);

  // Drag the right-middle handle outward so scaleX becomes ~1.6 (non-unit).
  const before = await activeBounds();
  const handle = await toClient(before.left + before.width, before.top + before.height / 2);
  const zoom = await page.evaluate(
    () => (window as unknown as { __openburn: Controller }).__openburn.canvas.getZoom(),
  );
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(handle.x + 40 * zoom, handle.y, { steps: 10 });
  await page.mouse.up();

  const scaled = await activeScale();
  expect(scaled.x).toBeGreaterThan(1.3);

  await fillField(panelW(), '240');
  const after = await activeBounds();
  // Bug regression: previously scale became 240/100 * 1.6 ≈ 3.84 (≈384 mm wide).
  expect(after.width).toBeCloseTo(240, 1);

  // Same from the top toolbar fields.
  await fillField(toolbarH(), '120');
  const afterH = await activeBounds();
  expect(afterH.height).toBeCloseTo(120, 1);
  expect(afterH.width).toBeCloseTo(240, 1);
});

test('toolbar and Shape Properties share one aspect lock and keep the ratio', async () => {
  await drawAndSelectRect();
  await setLock(false);

  // Toggling from either place updates both buttons.
  await toolbarLock().click();
  await expect(toolbarLock()).toHaveAttribute('aria-pressed', 'true');
  await expect(panelLock()).toHaveAttribute('aria-pressed', 'true');

  await panelLock().click();
  await expect(toolbarLock()).toHaveAttribute('aria-pressed', 'false');
  await expect(panelLock()).toHaveAttribute('aria-pressed', 'false');

  await setLock(true);
  const initial = await activeBounds();
  const ratio = initial.width / initial.height;

  // Width edit scales height proportionally (solver, not a precomputed pair).
  await fillField(panelW(), '300');
  let b = await activeBounds();
  expect(b.width).toBeCloseTo(300, 1);
  expect(b.width / b.height).toBeCloseTo(ratio, 2);

  // Height edit from the top toolbar scales width proportionally with the same lock.
  await fillField(toolbarH(), '150');
  b = await activeBounds();
  expect(b.height).toBeCloseTo(150, 1);
  expect(b.width / b.height).toBeCloseTo(ratio, 2);
});
