import { useCallback, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { LeaveGuard } from './LeaveGuard';
import styles from './Modal.module.css';
import { ModalContext, type FormInModal, type ModalControls } from './modalContext';
import { ToastLayer } from './ToastLayer';

const FIELDS = 'input:not([hidden]), select, textarea';

interface ModalProps {
  /** The id of its heading, which needs `tabIndex={-1}` because it can get focus. */
  labelledBy: string;
  /** Starts at the first field instead of at the heading. For a dialog that is a form. */
  startsAtFirstField?: boolean;
  /**
   * Called for Escape, for a click outside and by `CloseButton`, but only once nothing typed in a
   * `Form` inside would be lost. Has to take the modal off the page.
   */
  onClose: () => void;
  className: string | undefined;
  children: ReactNode;
}

/**
 * What `Dialog` and `Drawer` have in common. It is open for as long as it is on the page.
 *
 * The browser's own `<dialog>` does the hard parts: nothing behind it can be reached with a mouse,
 * a keyboard or a screen reader, and focus goes back to where it was when it closes.
 *
 * Every `Form` inside reports to it by itself. It asks before typed text is lost, and stays open
 * while a request is on its way.
 */
export function Modal({
  labelledBy,
  startsAtFirstField = false,
  onClose,
  className,
  children,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const wasPressedOutside = useRef(false);
  const isOnTopOfAnother = useContext(ModalContext) !== null;
  const [forms, setForms] = useState<readonly FormInModal[]>([]);
  const isBusy = forms.some(({ isSubmitting }) => isSubmitting);
  const changedForm = forms.find(({ hasChanges }) => hasChanges);

  // A layout effect, because it still finds the element on the page when it is cleaned up. The
  // browser only gives focus back if the dialog is closed before it is removed.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    const field = startsAtFirstField ? dialog.querySelector<HTMLElement>(FIELDS) : null;
    (field ?? document.getElementById(labelledBy))?.focus();
    return () => dialog.close();
  }, [labelledBy, startsAtFirstField]);

  const addForm = useCallback<ModalControls['addForm']>((form) => {
    setForms((current) => [...current, form]);
    return () => setForms((current) => current.filter((other) => other !== form));
  }, []);

  function close() {
    if (isBusy) return;
    if (changedForm) changedForm.askToDiscard(onClose);
    else onClose();
  }

  return (
    <dialog
      ref={dialogRef}
      className={`${styles.modal} ${className}`}
      aria-labelledby={labelledBy}
      // Not left to the browser, which can close several dialogs on top of each other with one
      // press. Something inside may have used the key itself, such as an open list of options.
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        close();
      }}
      // The browser's own way of asking, such as for the back gesture on a phone. A file field in
      // the dialog sends the same event when someone closes the file chooser without choosing.
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
      // Browsers don't always ask. The dialog then opens again, because it is up to `close`
      // whether it goes. The event arrives a moment later, and by then the dialog can be open
      // already: React runs effects twice during development.
      onClose={({ target, currentTarget }) => {
        if (target !== currentTarget || currentTarget.open) return;
        currentTarget.showModal();
        close();
      }}
      // The area around the dialog counts as the dialog itself. Both halves of the click have to
      // be there: someone selecting text may let go of the button outside.
      onMouseDown={({ target, currentTarget }) => {
        wasPressedOutside.current = target === currentTarget;
      }}
      onClick={({ target, currentTarget }) => {
        if (wasPressedOutside.current && target === currentTarget) close();
      }}
    >
      <ToastLayer />
      <ModalContext value={{ close, isBusy, addForm }}>{children}</ModalContext>
      {/* Only one, because React Router can ask one question at a time. */}
      {changedForm && !isOnTopOfAnother && <LeaveGuard form={changedForm} />}
    </dialog>
  );
}
