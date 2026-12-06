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
};

async function loadRectAt(left: number) {
  await page.evaluate(async (left) => {
    const ws = (window as unknown as { __openburn: Ws }).__openburn;
    const doc = ws.snapshotDocument();
    doc.canvas.objects = [
      { type: 'Rect', version: '6.5.1', left, top: 50, width: 30, height: 20, fill: null, stroke: '#ff0000', strokeWidth: 0, layerId: doc.layers[0].id },
    ];
    await ws.applyRecoveredDocument(doc, null);
  }, left);
}

async function connectSimulator() {
  const laser = page.locator('#panel-laser');
  await laser.locator('select').nth(1).selectOption('mock');
  await laser.getByRole('button', { name: /Connect/ }).click();
  await expect(laser.getByRole('button', { name: /Start/ })).toBeEnabled({ timeout: 15_000 });
}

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

test('warns before a job that goes to negative coordinates', async () => {
  // Bottom-left origin (default): 20 mm left of the bed is machine X = -20.
  await loadRectAt(-20);
  await connectSimulator();
  await page.locator('#panel-laser').getByRole('button', { name: /Start/ }).click();
  const dialog = page.locator('.dialog', { hasText: 'Outside the work area' });
  await expect(dialog).toBeVisible();
  // About 20 mm: the cut follows the drawn outline, half a display stroke inside left/top.
  await expect(dialog).toContainText(/X goes down to −(19\.\d|20\.0) mm/);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#panel-laser').getByRole('button', { name: /Stop/ })).toBeDisabled();
});

test('refuses it when negative coordinates are forbidden in the device settings', async () => {
  await page.evaluate(() => {
    const raw = localStorage.getItem('openburn.device');
    const device = raw ? JSON.parse(raw) : {};
    localStorage.setItem('openburn.device', JSON.stringify({ ...device, forbidNegativeCoordinates: true }));
  });
  await page.reload();
  // The reload leaves an autosave draft behind: discard it.
  const recovery = page.locator('.dialog', { hasText: 'Recover Unsaved Work' });
  await recovery.getByRole('button', { name: 'Discard' }).click({ timeout: 10_000 }).catch(() => {});
  await dismissWelcome(page);
  await page.waitForFunction(() => !!(window as unknown as { __openburn?: unknown }).__openburn);
  await loadRectAt(-20);
  await connectSimulator();
  await page.locator('#panel-laser').getByRole('button', { name: /Start/ }).click();
  const dialog = page.locator('.dialog', { hasText: 'Outside the work area' });
  await expect(dialog.getByRole('button', { name: 'Start anyway' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
});

test('a job on the bed starts without asking', async () => {
  await loadRectAt(20);
  await page.locator('#panel-laser').getByRole('button', { name: /Start/ }).click();
  await expect(page.locator('.dialog', { hasText: 'Outside the work area' })).toHaveCount(0);
  await expect(page.locator('#panel-laser').getByRole('button', { name: /Stop/ })).toBeEnabled();
});
