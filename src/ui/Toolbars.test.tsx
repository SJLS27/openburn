import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { store } from '@/state/store';
import { NumericToolbar, TextToolbar } from './Toolbars';

// The toolbar only forwards patches to the workspace; mounting the real
// controller would drag Fabric in for no benefit.
const mocks = vi.hoisted(() => ({
  applyTextStyle: vi.fn(),
  applyNumeric: vi.fn(),
}));

vi.mock('@/ui/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui/common')>();
  return {
    ...actual,
    useWorkspace: () => ({
      applyTextStyle: mocks.applyTextStyle,
      applyNumeric: mocks.applyNumeric,
    }),
  };
});

function selectText(count = 1) {
  store.setState({
    selection: {
      count,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      angle: 0,
      layerIds: ['layer-1'],
      overrideCount: 0,
      zOffset: 0,
      cutPriority: 0,
    },
  });
}

beforeEach(() => {
  mocks.applyTextStyle.mockReset();
  mocks.applyNumeric.mockReset();
  store.setState({ selection: null, lockAspect: true });
});

describe('TextToolbar alignment', () => {
  it('applies left, center and right alignment to the selection', async () => {
    selectText();
    render(<TextToolbar />);

    await userEvent.click(screen.getByTitle('Align text center'));
    expect(mocks.applyTextStyle).toHaveBeenLastCalledWith({ textAlign: 'center' });

    await userEvent.click(screen.getByTitle('Align text right'));
    expect(mocks.applyTextStyle).toHaveBeenLastCalledWith({ textAlign: 'right' });

    await userEvent.click(screen.getByTitle('Align text left'));
    expect(mocks.applyTextStyle).toHaveBeenLastCalledWith({ textAlign: 'left' });
  });

  it('highlights the active alignment', async () => {
    selectText();
    render(<TextToolbar />);

    await userEvent.click(screen.getByTitle('Align text right'));

    expect(screen.getByTitle('Align text right').className).toContain('active');
    expect(screen.getByTitle('Align text left').className).not.toContain('active');
  });

  it('disables the alignment buttons without a selection', () => {
    render(<TextToolbar />);

    expect(screen.getByTitle('Align text left')).toBeDisabled();
    expect(screen.getByTitle('Align text center')).toBeDisabled();
    expect(screen.getByTitle('Align text right')).toBeDisabled();
  });
});

describe('NumericToolbar aspect lock', () => {
  function xywhInputs(): HTMLInputElement[] {
    return Array.from(document.querySelectorAll<HTMLInputElement>('.tb-group input.input.tiny'));
  }

  it('shares lockAspect with the store and the Shape Properties lock', async () => {
    selectText();
    store.setState({
      lockAspect: false,
      selection: {
        count: 1,
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        angle: 0,
        layerIds: ['layer-1'],
        overrideCount: 0,
        zOffset: 0,
        cutPriority: 0,
      },
    });
    render(<NumericToolbar />);

    const toggle = screen.getByRole('button', { name: 'Lock aspect ratio' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(toggle.className).not.toContain('active');

    await userEvent.click(toggle);
    expect(store.getState().lockAspect).toBe(true);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    // Changing the store elsewhere (e.g. the side panel button) updates it too.
    act(() => store.setState({ lockAspect: false }));
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
  });

  it('sends only the edited dimension even when the lock is on', async () => {
    store.setState({
      lockAspect: true,
      selection: {
        count: 1,
        x: 10,
        y: 20,
        width: 100,
        height: 50,
        angle: 0,
        layerIds: ['layer-1'],
        overrideCount: 0,
        zOffset: 0,
        cutPriority: 0,
      },
    });
    render(<NumericToolbar />);

    const w = xywhInputs()[2];
    await userEvent.clear(w);
    await userEvent.type(w, '200{Enter}');
    expect(mocks.applyNumeric).toHaveBeenCalledTimes(1);
    expect(mocks.applyNumeric).toHaveBeenLastCalledWith({ width: 200 });

    const h = xywhInputs()[3];
    await userEvent.clear(h);
    await userEvent.type(h, '80{Enter}');
    expect(mocks.applyNumeric).toHaveBeenLastCalledWith({ height: 80 });
  });
});
