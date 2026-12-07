import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { bedOverflow } from '@/gcode/bedBounds';
import { OutOfBedDialog } from './OutOfBedDialog';

const BED = { width: 400, height: 300 };
const negative = bedOverflow({ minX: -4, minY: 10, maxX: 50, maxY: 50 }, BED, 'bottom-left')!;
const beyond = bedOverflow({ minX: 10, minY: 10, maxX: 420, maxY: 50 }, BED, 'bottom-left')!;

describe('OutOfBedDialog', () => {
  it('explains negative coordinates and lets the user start anyway', async () => {
    const onProceed = vi.fn();
    render(<OutOfBedDialog overflow={negative} kind="job" forbidNegative={false} onCancel={vi.fn()} onProceed={onProceed} />);
    expect(screen.getByText(/X goes down to −4\.0 mm/)).toBeInTheDocument();
    expect(screen.getByText(/skip steps/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Start anyway' }));
    expect(onProceed).toHaveBeenCalled();
  });

  it('refuses negative coordinates when the device setting forbids them', async () => {
    const onCancel = vi.fn();
    render(<OutOfBedDialog overflow={negative} kind="frame" forbidNegative onCancel={onCancel} onProceed={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Frame anyway' })).toBeDisabled();
    expect(screen.getAllByText(/refused in Settings → Device/).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });

  it('only warns when the job goes past the far edges', () => {
    render(<OutOfBedDialog overflow={beyond} kind="job" forbidNegative onCancel={vi.fn()} onProceed={vi.fn()} />);
    expect(screen.getByText(/X goes 20\.0 mm past the bed width/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start anyway' })).toBeEnabled();
  });
});
