import type { Corner, LeftoverMode, NestOptions, Side } from './types';
import { DEFAULT_NEST_ENGINE } from './registry';

/**
 * Persisted Nesting dialog settings (versioned, like `openburn.snap`).
 * Lengths are millimetres.
 */
export interface NestSettings {
  version: 1;
  sheetWidth: number;
  sheetHeight: number;
  sheetX: number;
  sheetY: number;
  spacing: number;
  margin: number;
  /** Free rotation uses {@link FREE_ROTATION_STEP}; otherwise `rotationStep`. */
  freeRotation: boolean;
  rotationStep: number;
  allowMirror: boolean;
  keepTextUnmirrored: boolean;
  leftover: 'center' | 'corner' | 'side';
  corner: Corner;
  side: Side;
  selectionOnly: boolean;
  timeLimit: number;
  engine: string;
}

export const NEST_SETTINGS_KEY = 'openburn.nesting';

/** Angular step used for "free" rotation, degrees. */
export const FREE_ROTATION_STEP = 5;

export const DEFAULT_NEST_SETTINGS: NestSettings = {
  version: 1,
  sheetWidth: 300,
  sheetHeight: 300,
  sheetX: 0,
  sheetY: 0,
  spacing: 1,
  margin: 2,
  freeRotation: true,
  rotationStep: 90,
  allowMirror: false,
  keepTextUnmirrored: true,
  leftover: 'side',
  corner: 'bottomRight',
  side: 'right',
  selectionOnly: true,
  timeLimit: 30,
  engine: DEFAULT_NEST_ENGINE,
};

const CORNERS: Corner[] = ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'];
const SIDES: Side[] = ['top', 'bottom', 'left', 'right'];

function num(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function oneOf<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

export function normalizeNestSettings(stored: unknown): NestSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<NestSettings>;
  const d = DEFAULT_NEST_SETTINGS;
  return {
    version: 1,
    sheetWidth: num(s.sheetWidth, d.sheetWidth, 1, 10000),
    sheetHeight: num(s.sheetHeight, d.sheetHeight, 1, 10000),
    sheetX: num(s.sheetX, d.sheetX, -10000, 10000),
    sheetY: num(s.sheetY, d.sheetY, -10000, 10000),
    spacing: num(s.spacing, d.spacing, 0, 100),
    margin: num(s.margin, d.margin, 0, 1000),
    freeRotation: bool(s.freeRotation, d.freeRotation),
    rotationStep: num(s.rotationStep, d.rotationStep, 0, 360),
    allowMirror: bool(s.allowMirror, d.allowMirror),
    keepTextUnmirrored: bool(s.keepTextUnmirrored, d.keepTextUnmirrored),
    leftover: oneOf(s.leftover, ['center', 'corner', 'side'] as const, d.leftover),
    corner: oneOf(s.corner, CORNERS, d.corner),
    side: oneOf(s.side, SIDES, d.side),
    selectionOnly: bool(s.selectionOnly, d.selectionOnly),
    timeLimit: num(s.timeLimit, d.timeLimit, 1, 3600),
    engine: typeof s.engine === 'string' && s.engine ? s.engine : d.engine,
  };
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadNestSettings(store: Storage | null = storage()): NestSettings {
  try {
    const raw = store?.getItem(NEST_SETTINGS_KEY);
    return normalizeNestSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_NEST_SETTINGS };
  }
}

export function saveNestSettings(settings: NestSettings, store: Storage | null = storage()): void {
  try {
    store?.setItem(NEST_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage full or blocked: settings simply are not remembered */
  }
}

export function leftoverMode(s: NestSettings): LeftoverMode {
  if (s.leftover === 'corner') return { kind: 'corner', corner: s.corner };
  if (s.leftover === 'side') return { kind: 'side', side: s.side };
  return { kind: 'center' };
}

/** Engine options for a run (seed and variant are filled in per worker). */
export function nestOptions(s: NestSettings): NestOptions {
  return {
    spacing: s.spacing,
    margin: s.margin,
    rotationStep: s.freeRotation ? FREE_ROTATION_STEP : s.rotationStep,
    allowMirror: s.allowMirror,
    leftover: leftoverMode(s),
    commonLine: false,
    timeLimit: s.timeLimit,
    seed: 1,
    variant: 0,
  };
}
