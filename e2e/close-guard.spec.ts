import path from 'node:path';
import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { createTestProfile, dismissWelcome, launchEnv, removeTestProfile } from './helpers';

const repoRoot = path.resolve(__dirname, '..');

let app: ElectronApplication;
let page: Page;
const profile = createTestProfile();

test.beforeAll(async () => {
  const env = launchEnv(profile);
  delete env.OPENBURN_NO_CLOSE_PROMPT;
  app = await electron.launch({ args: [repoRoot, '--no-sandbox'], env });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  await dismissWelcome(page);
  await page.waitForFunction(() => !!(window as unknown as { __openburn?: unknown }).__openburn);
});

test.afterAll(async () => {
  await app?.close().catch(() => {});
  removeTestProfile(profile);
});

const requestClose = () =>
  app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });

const windowCount = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);

test('closing with unsaved changes asks first; Cancel keeps the window', async () => {
  // Any edit marks the document dirty.
  await page.evaluate(() => (window as unknown as { __openburn: { afterChange: () => void } }).__openburn.afterChange());
  await expect(page).toHaveTitle(/\*/);

  await requestClose();
  const dialog = page.locator('.dialog', { hasText: 'Unsaved Changes' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await windowCount()).toBe(1);

  // Asking again works after a cancel.
  await requestClose();
  await expect(dialog).toBeVisible();
  const closed = app.waitForEvent('close');
  await dialog.getByRole('button', { name: /Don.t Save|Discard/ }).click();
  await closed;
});
