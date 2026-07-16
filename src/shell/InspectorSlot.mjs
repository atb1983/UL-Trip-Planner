/**
 * InspectorSlot — P1.1 PR-N — the right-side inspector slot wrapper.
 * ================================================================
 *
 * Wraps a DOM container (`#shell-inspector` by default) with
 * open/close + setContent APIs. CSS class `inspector-open` drives
 * the visual state (width + transition); the class lives on the
 * container so existing `#shell-inspector` rules + the new
 * `.inspector-open` overrides compose cleanly.
 *
 * Why a class instead of a function?
 *  - Encapsulates the `isOpen` state so multiple callers can read it
 *    without race conditions (vs a closure that would lose state on
 *    reassignment).
 *  - Allows future variants (e.g. left inspector, fullscreen inspector)
 *    by instantiating with different slotIds — same API surface.
 *
 * The singleton `globalRightInspector` is the default-instance for
 * the 420px right-side panel defined in src/shell/chrome/Shell.html.
 * Consumers don't have to instantiate unless they need a custom slot.
 *
 * Tests: src/shell/shell.tests.js
 *  - open/close toggles isOpen + inspector-open class
 *  - setContent accepts string OR HTMLElement
 *  - setContent with invalid type throws (loud-failure contract)
 */

export class InspectorSlot {
  /**
   * @param {string} [slotId='shell-inspector'] — DOM id of the slot container
   */
  constructor(slotId = 'shell-inspector') {
    this.slotId = slotId;
    this.isOpen = false;
  }

  /** @returns {HTMLElement | null} */
  get container() {
    return (typeof document !== 'undefined')
      ? document.getElementById(this.slotId)
      : null;
  }

  /**
   * Set the inspector's inner content. Accepts an HTML string OR an
   * HTMLElement / DocumentFragment.
   * @param {string | Node} htmlStringOrElement
   * @returns {boolean} — false if the container is missing
   */
  setContent(htmlStringOrElement) {
    const c = this.container;
    if (!c) return false;
    c.innerHTML = '';
    if (typeof htmlStringOrElement === 'string') {
      c.innerHTML = htmlStringOrElement;
    } else if (htmlStringOrElement && typeof htmlStringOrElement === 'object' && 'nodeType' in htmlStringOrElement) {
      c.appendChild(htmlStringOrElement);
    } else {
      throw new Error(
        `InspectorSlot.setContent: expected string or Node, got ${typeof htmlStringOrElement}`
      );
    }
    return true;
  }

  /** Open the inspector (adds .inspector-open class). No-op if missing. */
  open() {
    this.isOpen = true;
    const c = this.container;
    if (c) c.classList.add('inspector-open');
  }

  /** Close the inspector (removes .inspector-open class). No-op if missing. */
  close() {
    this.isOpen = false;
    const c = this.container;
    if (c) c.classList.remove('inspector-open');
  }

  /** Toggle open/close based on current isOpen state. */
  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }
}

/**
 * Default singleton for the 420px right-side inspector panel defined
 * in src/shell/chrome/Shell.html. Window-attached for legacy-script
 * callers + inline-handler compatibility.
 */
export const globalRightInspector = new InspectorSlot('shell-inspector');

if (typeof window !== 'undefined') {
  window.globalRightInspector = globalRightInspector;
  window.InspectorSlot = InspectorSlot;
}