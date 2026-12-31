import { createContext, useContext } from 'react';

/** What the page and every open dialog need to show a toast at the right one of them. */
export interface Toasts {
  toast: { id: number; text: string } | undefined;
  showToast: (text: string) => void;
  /** The one that is on top, where people look and which screen readers can reach. */
  topLayer: string | undefined;
  /** Adds a dialog that has just opened. Returns what to call when it closes. */
  addLayer: (id: string) => () => void;
}

/** Filled in by `ToastProvider`, which is around every signed-in page. */
export const ToastContext = createContext<Toasts | null>(null);

/**
 * Confirms a saved change with a short message that goes away by itself: `showToast('Saved.')`.
 *
 * Works from inside a dialog as well, also when the dialog closes at the same moment. Not for
 * errors, which have to stay until they are read: use `Alert`.
 */
export function useToast(): (text: string) => void {
  const toasts = useContext(ToastContext);
  if (toasts === null) throw new Error('useToast was called outside ToastProvider');
  return toasts.showToast;
}
