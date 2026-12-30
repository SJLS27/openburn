import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NumberField } from './common';
import type { Units } from '@/types/document';

function Harness({
  initialMm = 100,
  units = 'mm',
  decimals = 2,
  onChange = vi.fn(),
}: {
  initialMm?: number;
  units?: Units;
  decimals?: number;
  onChange?: (mm: number) => void;
}) {
  const [mm, setMm] = useState(initialMm);
  return (
    <>
      <NumberField
        value={mm}
        units={units}
        decimals={decimals}
        onChange={(v) => {
          setMm(v);
          onChange(v);
        }}
      />
      <input aria-label="Other field" />
    </>
  );
}

describe('NumberField', () => {
  it('does not commit when focused and blurred without edits', async () => {
    const onChange = vi.fn();
    render(<Harness initialMm={100} onChange={onChange} />);
    const input = document.querySelector('input')!;

    await userEvent.click(input);
    await userEvent.click(screen.getByLabelText('Other field'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not commit when re-typing the current value and pressing Enter', async () => {
    const onChange = vi.fn();
    render(<Harness initialMm={100} onChange={onChange} />);
    const input = document.querySelector('input')!;

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, '100{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('100.00');
  });

  it('does not commit a rounded display value back over a more exact value', async () => {
    // 100.004 displays as 100.00; blurring must not shrink the model to 100.
    const onChange = vi.fn();
    render(<Harness initialMm={100.004} onChange={onChange} />);
    const input = document.querySelector('input')!;

    await userEvent.click(input);
    await userEvent.keyboard('{Enter}');
    await userEvent.click(input);
    await userEvent.click(screen.getByLabelText('Other field'));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('commits a new value once and stays idempotent across later focus/blur', async () => {
    const onChange = vi.fn();
    render(<Harness initialMm={100} onChange={onChange} />);
    const input = document.querySelector('input')!;

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, '250{Enter}');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith(250);
    expect((input as HTMLInputElement).value).toBe('250.00');

    // Revisiting the field without changing it must not re-apply the size.
    await userEvent.click(input);
    await userEvent.click(screen.getByLabelText('Other field'));

    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('converts display units to mm only when the user enters a new value', async () => {
    const onChange = vi.fn();
    render(<Harness initialMm={50.8} units="in" onChange={onChange} />);
    const input = document.querySelector('input')!;

    expect((input as HTMLInputElement).value).toBe('2.00');
    await userEvent.click(input);
    await userEvent.click(screen.getByLabelText('Other field'));
    expect(onChange).not.toHaveBeenCalled();

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, '3{Enter}');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(76.2);
  });

  it('restores the current value on blur if the text is not a number', async () => {
    const onChange = vi.fn();
    render(<Harness initialMm={42} onChange={onChange} />);
    const input = document.querySelector('input')!;

    await userEvent.click(input);
    await userEvent.clear(input);
    await userEvent.type(input, 'abc{Enter}');

    expect(onChange).not.toHaveBeenCalled();
    expect((input as HTMLInputElement).value).toBe('42.00');
  });
});
