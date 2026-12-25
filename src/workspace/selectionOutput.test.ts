// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Canvas, Rect } from 'fabric';
import { store } from '@/state/store';
import { createEmptyDocument } from '@/types/document';
import { saveTextFile } from '@/core/fileApi';
import { WorkspaceController } from './WorkspaceController';

vi.mock('@/core/fileApi', async (original) => ({
  ...await original<typeof import('@/core/fileApi')>(),
  saveTextFile: vi.fn(),
}));

let controller: WorkspaceController;
let canvas: Canvas;

beforeEach(() => {
  vi.spyOn(Canvas.prototype, 'requestRenderAll').mockImplementation(() => {});
  store.replaceDocument(createEmptyDocument());
  store.setState({ cutSelectionOnly: true });
  controller = new WorkspaceController(
    document.createElement('div'), document.createElement('canvas'), document.createElement('canvas'),
  );
  canvas = (controller as unknown as { canvas: Canvas }).canvas;
  for (const left of [20, 200]) {
    const shape = new Rect({ width: 10, height: 10, left, top: 20 });
    Object.assign(shape, { layerId: store.getState().activeLayerId });
    canvas.add(shape);
  }
  vi.mocked(saveTextFile).mockReset().mockResolvedValue(true);
});

afterEach(() => {
  controller.dispose();
  vi.restoreAllMocks();
});

it('uses the selected graphics for the default preview and output plan', async () => {
  canvas.setActiveObject(canvas.getObjects()[0]);
  const plan = await controller.generateJob();
  expect(plan.bounds.maxX).toBeLessThan(50);
  expect(plan.cutDistance).toBeGreaterThan(0);
  expect((await controller.generateJob(false)).bounds.maxX).toBeGreaterThan(150);
});

it('does not export the entire drawing when the selected set is empty', async () => {
  await controller.exportGcode();
  expect(saveTextFile).not.toHaveBeenCalled();
});

it('skips header-only exports when no layer has output enabled', async () => {
  store.updateCutSettings(store.getState().activeLayerId, { output: false });
  await controller.exportGcode(false);
  expect(saveTextFile).not.toHaveBeenCalled();
});
