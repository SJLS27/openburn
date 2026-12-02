// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_NEST_SETTINGS,
  FREE_ROTATION_STEP,
  loadNestSettings,
  nestOptions,
  NEST_SETTINGS_KEY,
  normalizeNestSettings,
  saveNestSettings,
} from './settings';

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('nesting/settings', () => {
  it('falls back to defaults field by field', () => {
    const s = normalizeNestSettings({ sheetWidth: 450, spacing: -3, leftover: 'nope', corner: 'topLeft' });
    expect(s.sheetWidth).toBe(450);
    expect(s.spacing).toBe(0);
    expect(s.leftover).toBe(DEFAULT_NEST_SETTINGS.leftover);
    expect(s.corner).toBe('topLeft');
    expect(s.sheetHeight).toBe(DEFAULT_NEST_SETTINGS.sheetHeight);
  });

  it('round-trips through storage and survives garbage', () => {
    const storage = memoryStorage();
    saveNestSettings({ ...DEFAULT_NEST_SETTINGS, sheetWidth: 123 }, storage);
    expect(loadNestSettings(storage).sheetWidth).toBe(123);
    storage.setItem(NEST_SETTINGS_KEY, '{not json');
    expect(loadNestSettings(storage)).toEqual(DEFAULT_NEST_SETTINGS);
  });

  it('builds engine options from the dialog settings', () => {
    const free = nestOptions({ ...DEFAULT_NEST_SETTINGS, freeRotation: true });
    expect(free.rotationStep).toBe(FREE_ROTATION_STEP);
    expect(free.commonLine).toBe(false);
    const stepped = nestOptions({ ...DEFAULT_NEST_SETTINGS, freeRotation: false, rotationStep: 90 });
    expect(stepped.rotationStep).toBe(90);
    expect(nestOptions({ ...DEFAULT_NEST_SETTINGS, leftover: 'corner', corner: 'topRight' }).leftover).toEqual({
      kind: 'corner',
      corner: 'topRight',
    });
    expect(nestOptions({ ...DEFAULT_NEST_SETTINGS, leftover: 'center' }).leftover).toEqual({ kind: 'center' });
  });
});
