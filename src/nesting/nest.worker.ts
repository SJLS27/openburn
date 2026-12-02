/// <reference lib="webworker" />
/**
 * Runs one nesting engine off the UI thread. Messages:
 *   in:  { type: 'run', engine, parts, sheet, options } | { type: 'stop' }
 *   out: { type: 'progress', result } | { type: 'done', result } | { type: 'error', message }
 */
import { getNestEngine } from './registry';
import type { NestOptions, NestPart, NestSheet } from './types';

interface RunMessage {
  type: 'run';
  engine: string;
  parts: NestPart[];
  sheet: NestSheet;
  options: NestOptions;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let controller: AbortController | null = null;

ctx.onmessage = (event: MessageEvent<RunMessage | { type: 'stop' }>) => {
  const msg = event.data;
  if (msg.type === 'stop') {
    controller?.abort();
    return;
  }
  if (msg.type !== 'run') return;
  controller = new AbortController();
  getNestEngine(msg.engine)
    .run(msg.parts, msg.sheet, msg.options, (result) => ctx.postMessage({ type: 'progress', result }), controller.signal)
    .then((result) => ctx.postMessage({ type: 'done', result }))
    .catch((err: unknown) => ctx.postMessage({ type: 'error', message: String(err) }));
};
