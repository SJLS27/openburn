// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Canvas, Rect } from 'fabric';
import { store } from '@/state/store';
import { createEmptyDocument } from '@/types/document';
import { saveProjectFile } from '@/core/fileApi';
import { WorkspaceController } from './WorkspaceController';

vi.mock('@/core/fileApi', async (original) => ({
  ...await original<typeof import('@/core/fileApi')>(),
  saveProjectFile: vi.fn(),
}));

let controller: WorkspaceController;
let canvas: Canvas;

beforeEach(() => {
  vi.spyOn(Canvas.prototype, 'requestRenderAll').mockImplementation(() => {});
  store.replaceDocument(createEmptyDocument('A'), 'A.obrn');
  controller = new WorkspaceController(
    document.createElement('div'), document.createElement('canvas'), document.createElement('canvas'),
  );
  canvas = (controller as unknown as { canvas: Canvas }).canvas;
  vi.mocked(saveProjectFile).mockReset().mockResolvedValue('A.obrn');
});

afterEach(() => {
  controller.dispose();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('project file operations', () => {
  it('keeps the current path, edits and render settings when loading fails', async () => {
    store.setBed(555, 400);
    const render = canvas.renderOnAddRemove;
    vi.spyOn(canvas, 'loadFromJSON').mockImplementationOnce(async () => {
      canvas.renderOnAddRemove = false;
      throw new Error('Invalid canvas');
    });
    expect(await controller.applyRecoveredDocument(createEmptyDocument('B'), 'B.obrn')).toBe(false);
    expect(store.getState()).toMatchObject({ filePath: 'A.obrn', dirty: true, doc: { bed: { width: 555 } } });
    expect(canvas.renderOnAddRemove).toBe(render);
  });

  it('keeps edits made after the saved snapshot dirty', async () => {
    const saving = controller.saveDocument();
    store.setBed(555, 400);
    await saving;
    expect(store.getState()).toMatchObject({ dirty: true, doc: { bed: { width: 555 } } });
  });

  it('tracks canvas changes made during a write', async () => {
    const saving = controller.saveDocument();
    canvas.add(new Rect({ width: 10, height: 10 }));
    await saving;
    expect(store.getState().dirty).toBe(true);
  });

  it('keeps the last edit undoable after a quick save', async () => {
    canvas.add(new Rect({ width: 10, height: 10 }));
    await controller.saveDocument();
    expect(store.getState()).toMatchObject({ dirty: false, canUndo: true });
  });

  it('does not apply a late save to a different project', async () => {
    let finish!: (path: string) => void;
    vi.mocked(saveProjectFile).mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const saving = controller.saveDocument(true);
    expect(await controller.applyRecoveredDocument(createEmptyDocument('B'), 'B.obrn')).toBe(true);
    finish('A-copy.obrn');
    await saving;
    expect(store.getState()).toMatchObject({ filePath: 'B.obrn', dirty: true, doc: { meta: { name: 'B' } } });
  });

  it('opens the exact project returned by the desktop picker in one read', async () => {
    const readFile = vi.fn().mockResolvedValue(JSON.stringify(createEmptyDocument('B')));
    vi.stubGlobal('openburn', { isElectron: true, openFile: async () => 'B.obrn', readFile });
    await controller.openDocument();
    expect(readFile).toHaveBeenCalledTimes(1);
    expect(store.getState()).toMatchObject({ filePath: 'B.obrn', dirty: false });
  });
});
