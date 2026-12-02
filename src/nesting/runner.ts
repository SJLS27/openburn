/**
 * Runs a nesting engine in several Web Workers at once (each with its own
 * seed and strategy variant) and keeps the best result. Falls back to the UI
 * thread when workers are unavailable; engines yield regularly so the app
 * stays responsive either way.
 */
import { getNestEngine } from './registry';
import type { NestOptions, NestPart, NestResult, NestSheet } from './types';

export interface NestProgress {
  best: NestResult;
  /** Evaluations summed over all workers. */
  evaluations: number;
}

export interface NestRun {
  /** Resolves with the best result once every worker has finished. */
  done: Promise<NestResult | null>;
  /** Ask every worker to stop; `done` then resolves with the best so far. */
  stop(): void;
}

export interface StartOptions {
  engine: string;
  parts: NestPart[];
  sheet: NestSheet;
  options: NestOptions;
  onProgress: (progress: NestProgress) => void;
  /** Number of parallel workers (default: cores − 1, at most 4). */
  workers?: number;
}

function defaultWorkers(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  return Math.max(1, Math.min(4, cores - 1));
}

function createWorker(): Worker | null {
  try {
    if (typeof Worker === 'undefined') return null;
    return new Worker(new URL('./nest.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export function startNesting(start: StartOptions): NestRun {
  const count = Math.max(1, start.workers ?? defaultWorkers());
  let best: NestResult | null = null;
  const evaluations = new Array<number>(count).fill(0);
  const stoppers: (() => void)[] = [];

  const offer = (index: number, result: NestResult) => {
    evaluations[index] = result.evaluations;
    if (!best || result.score < best.score) best = result;
    start.onProgress({ best, evaluations: evaluations.reduce((a, b) => a + b, 0) });
  };

  const runInThread = (index: number, options: NestOptions): Promise<void> => {
    const ctrl = new AbortController();
    stoppers[index] = () => ctrl.abort();
    return getNestEngine(start.engine)
      .run(start.parts, start.sheet, options, (r) => offer(index, r), ctrl.signal)
      .then((r) => offer(index, r));
  };

  const runOne = (index: number): Promise<void> => {
    const options: NestOptions = {
      ...start.options,
      seed: (start.options.seed + index * 7919) >>> 0,
      variant: start.options.variant + index,
    };
    const worker = createWorker();
    if (!worker) return runInThread(index, options);
    return new Promise<void>((resolve) => {
      let started = false;
      let stopped = false;
      stoppers[index] = () => {
        stopped = true;
        worker.postMessage({ type: 'stop' });
      };
      worker.onmessage = (event: MessageEvent<{ type: string; result?: NestResult; message?: string }>) => {
        const msg = event.data;
        started = true;
        if (msg.result) offer(index, msg.result);
        if (msg.type === 'done' || msg.type === 'error') {
          if (msg.type === 'error') console.error('[nesting] worker failed:', msg.message);
          worker.terminate();
          resolve();
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        worker.terminate();
        // A worker that never started (blocked by the platform) runs in-thread instead.
        if (!started && !stopped) void runInThread(index, options).then(resolve, resolve);
        else resolve();
      };
      worker.postMessage({
        type: 'run',
        engine: start.engine,
        parts: start.parts,
        sheet: start.sheet,
        options,
      });
    });
  };

  const done = Promise.all(Array.from({ length: count }, (_, i) => runOne(i))).then(() => best);
  return {
    done,
    stop: () => stoppers.forEach((s) => s?.()),
  };
}
