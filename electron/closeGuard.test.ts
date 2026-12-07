// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { allowAppClose, createCloseGuard, setActiveCloseGuard } from './closeGuard';

function setup() {
  const askRenderer = vi.fn();
  const close = vi.fn();
  const guard = createCloseGuard({ askRenderer, close });
  const event = () => ({ preventDefault: vi.fn() });
  return { guard, askRenderer, close, event };
}

describe('electron/closeGuard', () => {
  it('closes straight away while no renderer handler is registered', () => {
    const { guard, askRenderer, event } = setup();
    const e = event();
    expect(guard.onWindowClose(e)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(askRenderer).not.toHaveBeenCalled();
  });

  it('holds the close and asks the renderer once', () => {
    const { guard, askRenderer, close, event } = setup();
    guard.rendererReady();
    const e1 = event();
    expect(guard.onWindowClose(e1)).toBe(true);
    expect(e1.preventDefault).toHaveBeenCalled();
    guard.onWindowClose(event());
    expect(askRenderer).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
  });

  it('closes when the renderer confirms, and lets that close through', () => {
    const { guard, close, event } = setup();
    guard.rendererReady();
    guard.onWindowClose(event());
    guard.confirm();
    expect(close).toHaveBeenCalledTimes(1);
    const e = event();
    expect(guard.onWindowClose(e)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('asks again after the user cancelled (renderer re-arms)', () => {
    const { guard, askRenderer, event } = setup();
    guard.rendererReady();
    guard.onWindowClose(event());
    guard.rendererReady();
    guard.onWindowClose(event());
    expect(askRenderer).toHaveBeenCalledTimes(2);
  });

  it('stops asking once the renderer is gone', () => {
    const { guard, event } = setup();
    guard.rendererReady();
    guard.rendererGone();
    expect(guard.onWindowClose(event())).toBe(false);
  });

  it('lets the updater quit without asking', () => {
    const { guard, event } = setup();
    guard.rendererReady();
    setActiveCloseGuard(guard);
    allowAppClose();
    expect(guard.onWindowClose(event())).toBe(false);
    setActiveCloseGuard(null);
  });
});
