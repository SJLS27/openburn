import path from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createTestProfile, dismissWelcome, launchEnv, removeTestProfile } from './helpers';

const repoRoot = path.resolve(__dirname, '..');
const profile = createTestProfile();

type Ws = {
  snapshotDocument: () => { canvas: { objects: unknown[] }; layers: { id: string }[] };
  applyRecoveredDocument: (doc: unknown, path: string | null) => Promise<boolean>;
  afterChange: () => void;
  canvas: { getObjects: () => unknown[] };
};

/** Launch on the shared profile with the close prompt enabled. */
async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const env = launchEnv(profile);
  delete env.OPENBURN_NO_CLOSE_PROMPT;
  const app = await electron.launch({ args: [repoRoot, '--no-sandbox'], env });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await page.waitForFunction(() => !!(window as unknown as { __openburn?: unknown }).__openburn);
  return { app, page };
}

/** An unsaved document with one rectangle. */
async function makeUnsavedWork(page: Page) {
  await dismissWelcome(page);
  await page.evaluate(async () => {
    const ws = (window as unknown as { __openburn: Ws }).__openburn;
    const doc = ws.snapshotDocument();
    doc.canvas.objects = [
      { type: 'Rect', version: '6.5.1', left: 10, top: 10, width: 30, height: 20, fill: null, stroke: '#ff0000', strokeWidth: 0, layerId: doc.layers[0].id },
    ];
    await ws.applyRecoveredDocument(doc, null);
    ws.afterChange();
  });
  await expect(page).toHaveTitle(/\*/);
  // Let the autosave scheduler write a draft, like a real session would.
  await page.waitForTimeout(2500);
}

const closeWindow = (app: ElectronApplication) =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

const objectCount = (page: Page) =>
  page.evaluate(() => (window as unknown as { __openburn: Ws }).__openburn.canvas.getObjects().length);

test.afterAll(() => removeTestProfile(profile));

test('autosave on close (default): closes without asking and restores the work on the next start', async () => {
  let { app, page } = await launch();
  await makeUnsavedWork(page);
  const closed = app.waitForEvent('close');
  await closeWindow(app);
  await closed;
  expect(await page.locator('.dialog', { hasText: 'Unsaved Changes' }).count().catch(() => 0)).toBe(0);

  ({ app, page } = await launch());
  await expect(page.locator('.dialog', { hasText: 'Recover Unsaved Work' })).toHaveCount(0);
  await expect.poll(() => objectCount(page)).toBe(1);
  await expect(page.getByText('Restored the unsaved work from the last session')).toBeVisible();
  await expect(page).toHaveTitle(/\*/);
  // Turn the setting off for the next test.
  await page.evaluate(() => localStorage.setItem('openburn.autosaveOnClose', 'false'));
  await page.evaluate(() => (window as unknown as { __openburn: { newDocument: () => void } }).__openburn.newDocument());
  await page.locator('.dialog', { hasText: 'Unsaved Changes' }).getByRole('button', { name: 'Discard' }).click({ timeout: 2000 }).catch(() => {});
  await app.close();
});

test('without autosave on close: asks, Cancel keeps the window, Discard closes and nothing comes back', async () => {
  let { app, page } = await launch();
  await makeUnsavedWork(page);

  await closeWindow(app);
  const dialog = page.locator('.dialog', { hasText: 'Unsaved Changes' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

  await closeWindow(app);
  await expect(dialog).toBeVisible();
  const closed = app.waitForEvent('close');
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await closed;

  ({ app, page } = await launch());
  await expect(page.locator('.dialog-header', { hasText: 'Welcome to OpenBurn' })).toBeVisible();
  await expect(page.locator('.dialog', { hasText: 'Recover Unsaved Work' })).toHaveCount(0);
  expect(await objectCount(page)).toBe(0);
  await page.evaluate(() => localStorage.removeItem('openburn.autosaveOnClose'));
  await app.close();
});
