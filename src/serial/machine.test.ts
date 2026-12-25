import { describe, expect, it } from 'vitest';
import { machine } from './machine';

describe('machine console', () => {
  it('greets with the build version, not a hardcoded one (regression)', () => {
    const first = machine.getState().logs[0];
    expect(first?.dir).toBe('info');
    expect(first?.text).toContain(`OpenBurn ${__APP_VERSION__}`);
    expect(first?.text).toContain('GRBL console ready');
    // The old literal stayed at 0.6.1 while the app moved on.
    expect(first?.text).not.toContain('0.6.1');
  });
});

import { afterEach, beforeEach, vi } from 'vitest';
import type { FirmwareSetting } from './dialect';
import type { Transport } from './transport';

/** Records writes and lets a test play controller replies. */
class FakeTransport implements Transport {
  readonly name = 'Fake';
  readonly isMock = false;
  writes: string[] = [];
  private data = new Set<(chunk: string) => void>();
  async connect(): Promise<void> {}
  async disconnect(): Promise<void> {}
  async write(data: string): Promise<void> {
    this.writes.push(data);
  }
  onData(h: (chunk: string) => void) {
    this.data.add(h);
    return () => this.data.delete(h);
  }
  private closes = new Set<() => void>();
  onClose(handler: () => void) {
    this.closes.add(handler);
    return () => this.closes.delete(handler);
  }
  close(): void {
    this.closes.forEach((handler) => handler());
  }
  reply(text: string): void {
    this.data.forEach((h) => h(text));
  }
}

async function connect(firmware: FirmwareSetting = 'auto'): Promise<FakeTransport> {
  const t = new FakeTransport();
  const m = machine as unknown as { firmware: FirmwareSetting; attach(t: Transport): Promise<void> };
  m.firmware = firmware;
  await m.attach(t);
  return t;
}

describe('machine controller dialects', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(async () => {
    await machine.disconnect(false);
    vi.useRealTimers();
  });

  it('asks the controller to identify itself before polling', async () => {
    const t = await connect();
    expect(t.writes).toEqual(['\n$I\n']);
    vi.advanceTimersByTime(1000);
    expect(t.writes).toEqual(['\n$I\n']);
  });

  it('keeps stock GRBL behaviour once identified', async () => {
    const t = await connect();
    t.reply('[VER:1.1h.20190825:]\n[OPT:V,15,128]\nok\n');
    t.writes = [];
    vi.advanceTimersByTime(260);
    expect(t.writes).toEqual(['?']);
    t.writes = [];
    machine.jog(10, 0, 600);
    expect(t.writes).toEqual(['$J=G91 X10 F600\n']);
  });

  it('falls back to stock GRBL when nothing answers (board still resetting)', async () => {
    const t = await connect();
    vi.advanceTimersByTime(1800);
    expect(t.writes.at(-1)).toBe('?');
  });

  it('switches to the xTool command set when the controller says so', async () => {
    const t = await connect();
    t.reply('ok\nok\n[XTool D1:ver 40.30.002.01 B1]\n');
    t.writes = [];
    vi.advanceTimersByTime(260);
    expect(t.writes).toEqual(['?\n']);

    t.reply('ok\n<MPos:-15.000000,4.500000,0.000000,0.000000>\nok:IDLE\n');
    expect(machine.getState().mpos).toEqual({ x: -15, y: 4.5, z: 0 });
    expect(machine.getState().status).toBe('idle');

    t.writes = [];
    machine.jog(0, -10, 6000);
    expect(t.writes).toEqual(['G91\nG1 Y-10 F6000 S0\nG90\nM2\n']);
  });

  it('honours a forced firmware setting without asking', async () => {
    const t = await connect('xtool');
    vi.advanceTimersByTime(260);
    expect(t.writes).toEqual(['?\n']);
  });

  it('forced GRBL behaves exactly as before: no $I, bare ? polls', async () => {
    const t = await connect('grbl');
    vi.advanceTimersByTime(260);
    expect(t.writes).toEqual(['?']);
  });

  it('resets only the controller whose job was stopped', async () => {
    const old = await connect('grbl');
    machine.runMacro(['G1 X5']);
    machine.stopJob();
    const next = await connect('grbl');
    vi.advanceTimersByTime(150);
    expect(next.writes).toEqual([]);
    expect(old.writes.slice(-2)).toEqual(['!', '\x18']);
  });

  it('keeps the next job out of a pending soft reset', async () => {
    const t = await connect('grbl');
    machine.runMacro(['G1 X1']);
    machine.stopJob();
    machine.runMacro(['G1 X2']);
    expect(t.writes).not.toContain('G1 X2\n');
    vi.advanceTimersByTime(120);
    machine.runMacro(['G1 X3']);
    expect(t.writes.slice(-2)).toEqual(['\x18', 'G1 X3\n']);
  });

  it('only attaches the latest of two concurrent connection requests', async () => {
    const [first, second] = await Promise.all([connect('grbl'), connect('grbl')]);
    first.close();
    machine.sendCommand('G90');
    expect(second.writes).toEqual(['G90\n']);
  });

  it('ignores replies and close events from a previous port', async () => {
    const old = await connect('grbl');
    const next = await connect('grbl');
    machine.runMacro(['G1 X5']);
    old.reply('ok\n');
    old.close();
    expect(machine.getState()).toMatchObject({ connected: true, jobActive: true });
    next.reply('ok\n');
    expect(machine.getState().lastJob?.completed).toBe(true);
  });

  it('discards partial lines and live values when a device disappears', async () => {
    const old = await connect('grbl');
    old.reply('<Run|FS:600,500>\nALARM:');
    old.close();
    expect(machine.getState()).toMatchObject({ feed: 0, spindle: 0 });
    const next = await connect('grbl');
    next.reply('1\n');
    expect(machine.getState().status).toBe('idle');
  });

  it('ignores a late write failure on a replaced port', async () => {
    const old = await connect('grbl');
    let reject!: (err: Error) => void;
    vi.spyOn(old, 'write').mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    machine.sendCommand('G90');
    await connect('grbl');
    reject(new Error('Port closed'));
    await Promise.resolve();
    expect(machine.getState().connected).toBe(true);
  });

  it('retains the alarm when aborting an active job', async () => {
    const t = await connect('grbl');
    machine.runMacro(['G1 X5']);
    t.reply('ALARM:1\n');
    expect(machine.getState()).toMatchObject({ status: 'alarm', jobActive: false });
  });

  it.each([['Door:0', 'door'], ['Hold:1', 'hold']])('reports %s with its substate', async (raw, status) => {
    const t = await connect('grbl');
    t.reply('<' + raw + '|FS:0,0>\n');
    expect(machine.getState().status).toBe(status);
  });
});
