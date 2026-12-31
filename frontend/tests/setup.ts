import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { installFakeLive } from './support/fakeLive';

// How long a test waits for something to appear. The default of one second is too short for a
// computer that is busy with other tests, and waiting longer costs nothing when all is well.
configure({ asyncUtilTimeout: 10_000 });

// jsdom has nothing to scroll.
Element.prototype.scrollIntoView = () => undefined;

/**
 * jsdom has the `<dialog>` element but can't open one as a modal. This adds what our code relies
 * on: `open`, the `close` event, Escape, and focus that goes back. It doesn't keep people away
 * from the page behind the dialog, so no test can show that a browser does.
 */
const focusedBefore = new WeakMap<HTMLDialogElement, Element | null>();

HTMLDialogElement.prototype.showModal = function () {
  focusedBefore.set(this, document.activeElement);
  this.open = true;
};

HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  const opener = focusedBefore.get(this);
  if (opener instanceof HTMLElement) opener.focus();
  // Browsers send it a moment later too.
  queueMicrotask(() => this.dispatchEvent(new Event('close')));
};

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
  if (dialog?.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
});

// jsdom's own WebSocket would really try to connect.
beforeEach(installFakeLive);

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
