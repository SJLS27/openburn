/**
 * Asks the renderer before the main window closes, so unsaved changes are not
 * lost silently. The renderer shows its own Save / Discard / Cancel dialog and
 * answers with `confirm()`; without a renderer listener (still loading,
 * crashed) the window closes as before.
 */
export interface CloseGuard {
  /** `close` event of the window: returns true when the close was held back. */
  onWindowClose(event: { preventDefault: () => void }): boolean;
  /** The renderer registered a close handler. */
  rendererReady(): void;
  /** The renderer reloaded or went away: close without asking. */
  rendererGone(): void;
  /** The renderer agreed to close (clean document, saved or discarded). */
  confirm(): void;
  /** Let the next close through without asking (app updates). */
  allowNextClose(): void;
}

export function createCloseGuard(deps: { askRenderer: () => void; close: () => void }): CloseGuard {
  let ready = false;
  let allowed = false;
  let asking = false;
  return {
    onWindowClose(event) {
      if (allowed || !ready) return false;
      event.preventDefault();
      if (!asking) {
        asking = true;
        deps.askRenderer();
      }
      return true;
    },
    rendererReady() {
      ready = true;
      asking = false;
    },
    rendererGone() {
      ready = false;
      asking = false;
    },
    confirm() {
      asking = false;
      allowed = true;
      deps.close();
    },
    allowNextClose() {
      allowed = true;
    },
  };
}

/** Set by main.ts; lets the updater quit without the unsaved-changes prompt. */
let current: CloseGuard | null = null;

export function setActiveCloseGuard(guard: CloseGuard | null): void {
  current = guard;
}

export function allowAppClose(): void {
  current?.allowNextClose();
}
