import path from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createTestProfile, dismissWelcome, launchEnv, removeTestProfile } from './helpers';

const repoRoot = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
const profile = createTestProfile();

type Ws = {
  newDocument: () => void;
  importSvg: (text: string, at?: unknown, name?: string) => Promise<void>;
  canvas: { getObjects: () => { width: number; height: number; scaleX: number; scaleY: number }[] };
};

const square = (attrs: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect x="0" y="0" width="1000" height="500" fill="none" stroke="#000" stroke-width="0"/></svg>`;

test.beforeAll(async () => {
  app = await electron.launch({ args: [repoRoot, '--no-sandbox'], env: launchEnv(profile) });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await dismissWelcome(page);
  await page.waitForFunction(() => !!(window as unknown as { __openburn?: unknown }).__openburn);
});

test.afterAll(async () => {
  await app?.close();
  removeTestProfile(profile);
});

test('an SVG with physical units keeps its real size, even larger than the bed', async () => {
  // 1000 units over 1000 mm: the rect is 1000 × 500 mm, far larger than the bed.
  const size = await page.evaluate(async (text) => {
    const ws = (window as unknown as { __openburn: Ws }).__openburn;
    ws.newDocument();
    await ws.importSvg(text, undefined, 'real.svg');
    // Geometry, not getBoundingRect() (which adds the on-screen stroke).
    const o = ws.canvas.getObjects()[0];
    return [o.width * o.scaleX, o.height * o.scaleY];
  }, square('width="1000mm" height="500mm" viewBox="0 0 1000 500"'));
  expect(size[0]).toBeCloseTo(1000, 1);
  expect(size[1]).toBeCloseTo(500, 1);
  await expect(page.locator('.dialog', { hasText: 'Size of the imported drawing' })).toHaveCount(0);
  await expect(page.getByText(/larger than the .* bed/)).toBeVisible();
});

test('an SVG without units asks for its size', async () => {
  await page.evaluate((text) => {
    const ws = (window as unknown as { __openburn: Ws }).__openburn;
    ws.newDocument();
    void ws.importSvg(text, undefined, 'unitless.svg');
  }, square('viewBox="0 0 1000 500"'));
  const dialog = page.locator('.dialog', { hasText: 'Size of the imported drawing' });
  await expect(dialog).toContainText('unitless.svg');
  const width = dialog.getByRole('spinbutton', { name: 'Width in millimetres' });
  await width.fill('120');
  await dialog.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const size = await page.evaluate(() => {
    const o = (window as unknown as { __openburn: Ws }).__openburn.canvas.getObjects()[0];
    return [o.width * o.scaleX, o.height * o.scaleY];
  });
  expect(size[0]).toBeCloseTo(120, 1);
  expect(size[1]).toBeCloseTo(60, 1);
});
