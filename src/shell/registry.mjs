/**
 * ShellRegistry — P1.1 PR-N — slot registry for the workspace shell.
 * ===================================================================
 *
 * Centralizes slot registration for the shell (header, rail, canvas,
 * inspector, footer). Components register a mount function keyed by
 * slot name; `globalMountShell()` calls `executeAll()` after the
 * shell DOM is in place to dispatch each mount function to its slot.
 *
 * Decoupled timing — components can `globalShellRegistry.register()`
 * either BEFORE or AFTER `globalMountShell()` runs (the registry
 * stores mount functions in memory; mount dispatch reads
 * `document.getElementById('shell-' + slotName)` at call-time).
 *
 * Source-of-truth contract: every slot name MUST match an `id` in
 * src/shell/chrome/Shell.html. The static source check in
 * shell.tests.js guards both ends of that contract.
 *
 * Tests: src/shell/shell.tests.js
 *  - register / get / list semantics
 *  - register throws on non-function mountFn (loud-failure contract)
 *  - executeAll dispatches to live containers + reports missing ones
 */

export class ShellRegistry {
  constructor() {
    /** @type {Map<string, (container: HTMLElement) => void>} */
    this.slots = new Map();
  }

  /**
   * Register a mount function for a named slot.
   * @param {string} slotName — matches `id="shell-<slotName>"` in Shell.html
   * @param {(container: HTMLElement) => void} mountFn
   */
  register(slotName, mountFn) {
    if (typeof mountFn !== 'function') {
      throw new Error(
        `ShellRegistry.register('${slotName}'): mountFn must be a function, got ${typeof mountFn}`
      );
    }
    if (this.slots.has(slotName)) {
      throw new Error(
        `ShellRegistry.register('${slotName}'): slot already registered (call executeAll or unregister() first)`
      );
    }
    this.slots.set(slotName, mountFn);
  }

  /** @returns {((container: HTMLElement) => void) | undefined} */
  get(slotName) {
    return this.slots.get(slotName);
  }

  /** @returns {string[]} — registered slot names (debug/introspection) */
  list() {
    return Array.from(this.slots.keys());
  }

  /**
   * Dispatch every registered mount function to its DOM container.
   * Silently skips slots whose container is missing from the live
   * document (e.g. if Shell.html wasn't included) and reports them
   * in the return value so callers can debug without throwing.
   *
   * Per-slot errors are caught + logged (not thrown) so one buggy
   * mount function can't block the rest of the shell from mounting.
   *
   * @returns {{dispatched: string[], missing: string[], errored: string[]}}
   */
  has(slotName) { return this.slots.has(slotName); }
  unregister(slotName) {
    const existed = this.slots.delete(slotName);
    return existed;
  }

    executeAll() {
    const dispatched = [];
    const missing = [];
    const errored = [];
    for (const [slotName, mountFn] of this.slots.entries()) {
      const container = (typeof document !== 'undefined')
        ? document.getElementById(`shell-${slotName}`)
        : null;
      if (!container) {
        missing.push(slotName);
        continue;
      }
      try {
        mountFn(container);
        dispatched.push(slotName);
      } catch (err) {
        errored.push(slotName);
        // console.error is sanctioned (AGENTS §4.5 — the no-console ban covers log/debug/info only)
        console.error(`[ShellRegistry] mount for '${slotName}' threw:`, err);
      }
    }
    return { dispatched, missing, errored };
  }
}

export const globalShellRegistry = new ShellRegistry();

// PR-R3.2: expose through the TripDialed bridge (see TripDialedBridge.mjs).
if (typeof window !== 'undefined') {
  TripDialed.register('globalShellRegistry', globalShellRegistry);
}