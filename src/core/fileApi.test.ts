import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveProjectFile } from './fileApi';

afterEach(() => vi.unstubAllGlobals());

describe('saving a project in Electron', () => {
  it.each([
    { writable: false, chosen: null, result: null },
    { writable: false, chosen: 'copy.obrn', result: 'copy.obrn' },
    { writable: true, chosen: null, result: 'original.obrn' },
  ])('respects write permission and the save dialog (%o)', async ({ writable, chosen, result }) => {
    const api = {
      isElectron: true,
      canWriteFile: vi.fn(async () => writable),
      saveFile: vi.fn(async () => chosen),
      writeFile: vi.fn(async () => true),
    };
    vi.stubGlobal('window', { openburn: api });
    expect(await saveProjectFile('design', '{}', 'original.obrn')).toBe(result);
    expect(api.saveFile).toHaveBeenCalledTimes(writable ? 0 : 1);
    if (result) expect(api.writeFile).toHaveBeenCalledWith(result, '{}');
    else expect(api.writeFile).not.toHaveBeenCalled();
  });
});
