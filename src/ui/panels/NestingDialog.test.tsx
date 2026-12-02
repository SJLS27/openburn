import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NEST_SETTINGS_KEY } from '@/nesting/settings';
import type { NestPart, NestResult } from '@/nesting/types';
import { NestingDialog } from './NestingDialog';

const PART: NestPart = {
  id: 'part-0',
  rings: [
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ],
  ],
  solids: [],
  lines: [],
  canMirror: true,
  quantity: 1,
};

const RESULT: NestResult = {
  placements: [{ partId: 'part-0', angle: 0, mirrored: false, x: 2, y: 2 }],
  unplaced: [],
  utilization: 0.25,
  score: 1,
  leftover: { x: 20, y: 0, width: 280, height: 300 },
  sharedEdges: [],
  evaluations: 42,
  elapsedMs: 10,
};

const mocks = vi.hoisted(() => ({
  collectNestParts: vi.fn(),
  applyNestResult: vi.fn(),
  startNesting: vi.fn(),
}));

vi.mock('@/ui/common', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui/common')>();
  return {
    ...actual,
    useWorkspace: () => ({
      collectNestParts: mocks.collectNestParts,
      applyNestResult: mocks.applyNestResult,
    }),
  };
});

vi.mock('@/nesting/runner', () => ({ startNesting: mocks.startNesting }));

beforeEach(() => {
  localStorage.clear();
  mocks.collectNestParts.mockReset();
  mocks.applyNestResult.mockReset();
  mocks.startNesting.mockReset();
  mocks.startNesting.mockImplementation(({ onProgress }) => {
    onProgress({ best: RESULT, evaluations: 42 });
    return { done: Promise.resolve(RESULT), stop: vi.fn() };
  });
});

describe('NestingDialog', () => {
  it('asks for a selection when there is nothing to nest', async () => {
    mocks.collectNestParts.mockReturnValue({ parts: [], skipped: 0 });
    render(<NestingDialog onClose={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.getByText(/Select the parts to nest first/)).toBeInTheDocument();
    expect(mocks.startNesting).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
  });

  it('runs the search with the dialog settings and applies the result', async () => {
    mocks.collectNestParts.mockReturnValue({ parts: [PART], skipped: 0 });
    const onClose = vi.fn();
    render(<NestingDialog onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Corner' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));

    expect(mocks.collectNestParts).toHaveBeenCalledWith(true, { keepTextUnmirrored: true });
    const call = mocks.startNesting.mock.calls[0][0];
    expect(call.sheet).toEqual({ x: 0, y: 0, width: 300, height: 300 });
    expect(call.options.leftover).toEqual({ kind: 'corner', corner: 'bottomRight' });
    expect(call.options.commonLine).toBe(false);

    const summary = () => document.querySelector('.nest-summary')?.textContent ?? '';
    await waitFor(() => expect(summary()).toMatch(/25% of the sheet used · 1\/1 parts/));
    expect(screen.getByText(/Largest offcut: 280 × 300 mm/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Restart' })).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(mocks.applyNestResult).toHaveBeenCalledWith(RESULT, call.sheet);
    expect(onClose).toHaveBeenCalled();
  });

  it('remembers the settings and hides options that do not apply', async () => {
    render(<NestingDialog onClose={vi.fn()} />);
    expect(screen.queryByText('Engine')).not.toBeInTheDocument();
    expect(screen.queryByText('Rotation step')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Free rotation' }));
    expect(screen.getByText('Rotation step')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Never mirror parts with text' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Allow mirrored parts' }));
    expect(screen.getByRole('checkbox', { name: 'Never mirror parts with text' })).toBeEnabled();
    const stored = JSON.parse(localStorage.getItem(NEST_SETTINGS_KEY)!);
    expect(stored.freeRotation).toBe(false);
    expect(stored.allowMirror).toBe(true);
  });
});
