// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Canvas, Rect } from 'fabric';
import { store } from '@/state/store';
import { createEmptyDocument } from '@/types/document';
import { WorkspaceController } from './WorkspaceController';

let controller: WorkspaceController;
let canvas: Canvas;

beforeEach(() => {
  vi.spyOn(Canvas.prototype, 'requestRenderAll').mockImplementation(() => {});
  store.replaceDocument(createEmptyDocument());
  controller = new WorkspaceController(
    document.createElement('div'), document.createElement('canvas'), document.createElement('canvas'),
  );
  canvas = (controller as unknown as { canvas: Canvas }).canvas;
});

afterEach(() => {
  controller.dispose();
  vi.restoreAllMocks();
});

it('undoes and redoes a ruler guide separately from the preceding shape', async () => {
  canvas.add(new Rect({ width: 20, height: 20 }));
  const guide = { axis: 'x' as const, position: 10 };
  controller.setGuides([guide]);
  controller.undo();
  await vi.waitFor(() => expect(store.getState().canRedo).toBe(true));
  expect(store.getState().doc.guides).toEqual([]);
  expect(canvas.getObjects()).toHaveLength(1);
  controller.redo();
  await vi.waitFor(() => expect(store.getState().doc.guides).toEqual([guide]));
});

it('discards the redo branch when a new edit is still debouncing', async () => {
  canvas.add(new Rect({ width: 20, height: 20 }));
  controller.undo();
  await vi.waitFor(() => expect(store.getState().canRedo).toBe(true));
  const replacement = new Rect({ width: 40, height: 40 });
  canvas.add(replacement);
  controller.redo();
  await vi.waitFor(() => expect(store.getState().canRedo).toBe(false));
  expect(canvas.getObjects()[0]).toBe(replacement);
});

it('displays a dropped guide in inches while retaining millimetres in the document', () => {
  store.setUnits('in');
  Object.assign(controller, { guideDrag: { axis: 'x', value: 25.4 } });
  canvas.fire('mouse:up', {} as never);
  expect(store.getState().doc.guides).toEqual([{ axis: 'x', position: 25.4 }]);
  expect(store.getState().statusText).toBe('Guide added at 1.0 in');
});
