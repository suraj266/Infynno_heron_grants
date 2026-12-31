import { createContext } from 'react';

/** What a form tells the dialog or drawer it is in, so that nothing is lost when that closes. */
export interface FormInModal {
  isSubmitting: boolean;
  hasChanges: boolean;
  /** Asks whether the changes may be lost. Calls `leave` if they may, and otherwise `stay`. */
  askToDiscard: (leave: () => void, stay?: () => void) => void;
}

/** What a dialog or drawer offers to everything inside it. */
export interface ModalControls {
  /** Closes it like Escape does, so a form in it can still ask or refuse. */
  close: () => void;
  /** A form in it is being sent. It stays open, because a refusal needs a place to be shown. */
  isBusy: boolean;
  /** Adds a form that is in it now. Returns what to call when the form changes or goes away. */
  addForm: (form: FormInModal) => () => void;
}

/** Filled in by `Modal`. Null for what isn't in a dialog or drawer. */
export const ModalContext = createContext<ModalControls | null>(null);
