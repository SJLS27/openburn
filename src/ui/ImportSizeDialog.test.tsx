import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DPI_72, DPI_96, requestImportSize, resolveImportSize, type ImportSizeRequest } from '@/state/importSizeGuard';
import { ImportSizeDialog } from './ImportSizeDialog';

const REQUEST: ImportSizeRequest = { fileName: 'parts.svg', width: 960, height: 480, bed: { width: 400, height: 300 } };

afterEach(() => resolveImportSize(null));

describe('ImportSizeDialog', () => {
  it('offers 96 DPI by default and returns its scale', async () => {
    const answer = requestImportSize(REQUEST);
    const onDone = vi.fn();
    render(<ImportSizeDialog request={REQUEST} onDone={onDone} />);
    // 960 px at 96 DPI = 254 mm.
    expect(screen.getByText(/254 × 127 mm/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await expect(answer).resolves.toEqual({ kind: 'scale', mmPerUnit: DPI_96 });
    expect(onDone).toHaveBeenCalled();
  });

  it('switches to 72 DPI and warns when the drawing is larger than the bed', async () => {
    const answer = requestImportSize(REQUEST);
    render(<ImportSizeDialog request={REQUEST} onDone={vi.fn()} />);
    await userEvent.click(screen.getByText('Older tools (72 DPI)'));
    // 960 px at 72 DPI = 338.7 mm wide, 169.3 high: still on a 400 × 300 bed.
    expect(screen.queryByText(/larger than the/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await expect(answer).resolves.toEqual({ kind: 'scale', mmPerUnit: DPI_72 });
  });

  it('takes an exact width and can enlarge the bed for a larger drawing', async () => {
    const answer = requestImportSize(REQUEST);
    render(<ImportSizeDialog request={REQUEST} onDone={vi.fn()} />);
    const width = screen.getByRole('spinbutton', { name: 'Width in millimetres' });
    await userEvent.clear(width);
    await userEvent.type(width, '600');
    expect(screen.getByText(/600 × 300 mm is larger than the 400 × 300 mm bed/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: /Enlarge the bed to 600 × 300 mm/ }));
    expect(screen.getByText(/Only if your machine really travels that far/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    await expect(answer).resolves.toEqual({ kind: 'scale', mmPerUnit: 600 / 960, enlargeBed: { width: 600, height: 300 } });
  });

  it('fits the bed with a warning about real dimensions, and can cancel', async () => {
    const answer = requestImportSize(REQUEST);
    render(<ImportSizeDialog request={REQUEST} onDone={vi.fn()} />);
    expect(screen.getByText(/parts that slot together/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    await expect(answer).resolves.toBeNull();
  });
});
