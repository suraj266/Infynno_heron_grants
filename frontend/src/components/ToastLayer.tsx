import { CircleCheck } from 'lucide-react';
import { useContext, useEffect, useId } from 'react';
import { ToastContext } from './toastContext';
import styles from './ToastLayer.module.css';

/**
 * A place where toasts can appear: one for the page, and one inside each open dialog.
 *
 * A dialog covers the page and hides it from screen readers, so a toast behind it would be missed.
 */
export function ToastLayer() {
  const id = useId();
  const toasts = useContext(ToastContext);
  const addLayer = toasts?.addLayer;
  useEffect(() => addLayer?.(id), [addLayer, id]);

  return (
    // Always on the page, because only a change inside it is announced.
    <div className={styles.layer} role="status">
      {toasts?.toast && toasts.topLayer === id && (
        <p key={toasts.toast.id} className={styles.toast}>
          <CircleCheck />
          {toasts.toast.text}
        </p>
      )}
    </div>
  );
}
