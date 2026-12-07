/**
 * Asks the user how big an imported drawing really is when the file does not
 * say (an SVG without physical units). The workspace calls
 * `requestImportSize`; the dialog mounted by App answers with
 * `resolveImportSize`.
 */

export const IMPORT_SIZE_EVENT = 'openburn:import-size';

export interface ImportSizeRequest {
  fileName: string;
  /** Drawing extent in the file's own units. */
  width: number;
  height: number;
  bed: { width: number; height: number };
}

export type ImportSizeChoice =
  /** Use this many millimetres per file unit. */
  | { kind: 'scale'; mmPerUnit: number; enlargeBed?: { width: number; height: number } };

let pending: { request: ImportSizeRequest; resolve: (c: ImportSizeChoice | null) => void } | null = null;

/** Resolves with the user's choice, or null when the import is cancelled. */
export function requestImportSize(request: ImportSizeRequest): Promise<ImportSizeChoice | null> {
  if (pending) return Promise.resolve(null);
  return new Promise((resolve) => {
    pending = { request, resolve };
    window.dispatchEvent(new CustomEvent(IMPORT_SIZE_EVENT, { detail: request }));
  });
}

export function resolveImportSize(choice: ImportSizeChoice | null): void {
  const p = pending;
  pending = null;
  p?.resolve(choice);
}

export function pendingImportSize(): ImportSizeRequest | null {
  return pending?.request ?? null;
}

/** Common resolutions programs use for unitless SVG coordinates. */
export const DPI_96 = 25.4 / 96;
export const DPI_72 = 25.4 / 72;
