import { gridEngine } from './engines/grid';
import type { NestEngine } from './types';

/**
 * Available nesting engines. Register a new engine here (or at runtime with
 * {@link registerNestEngine}) and it shows up in the Nesting dialog; the
 * dialog only shows the engine picker when there is more than one.
 */
const engines = new Map<string, NestEngine>([[gridEngine.id, gridEngine]]);

export const DEFAULT_NEST_ENGINE = gridEngine.id;

export function registerNestEngine(engine: NestEngine): void {
  engines.set(engine.id, engine);
}

export function getNestEngine(id: string): NestEngine {
  return engines.get(id) ?? engines.get(DEFAULT_NEST_ENGINE)!;
}

export function listNestEngines(): { id: string; label: string }[] {
  return [...engines.values()].map((e) => ({ id: e.id, label: e.label }));
}
