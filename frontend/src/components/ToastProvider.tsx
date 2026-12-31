import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ToastContext, type Toasts } from './toastContext';
import { ToastLayer } from './ToastLayer';

/** Long enough to read a short sentence twice. */
const VISIBLE_MS = 5_000;

/** Lets everything inside it show toasts with `useToast`. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toasts['toast']>();
  const [layers, setLayers] = useState<readonly string[]>([]);

  const showToast = useCallback((text: string) => {
    // A new id every time, so that the same message twice in a row is announced twice.
    setToast((previous) => ({ id: (previous?.id ?? 0) + 1, text }));
  }, []);

  const addLayer = useCallback((id: string) => {
    setLayers((current) => [...current, id]);
    return () => setLayers((current) => current.filter((layer) => layer !== id));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const toasts = useMemo(
    () => ({ toast, showToast, topLayer: layers.at(-1), addLayer }),
    [toast, showToast, layers, addLayer],
  );

  return (
    <ToastContext value={toasts}>
      {/* First, because the layer that is added last counts as the top one. */}
      <ToastLayer />
      {children}
    </ToastContext>
  );
}
