import { useCallback, useContext, useEffect, useState } from 'react';
import { ModalContext, type FormInModal } from './modalContext';
import type { FormState } from './useForm';

/** The ways on after the question whether changes may be lost. */
interface Question {
  leave: () => void;
  stay?: () => void;
}

/**
 * Asks before what is typed in a form is lost: when the form is left with its own Cancel button,
 * and when the dialog or drawer around it is closed. `Form` uses it, so every form has it.
 */
export function useUnsavedChanges({
  isSubmitting,
  hasChanges,
}: Pick<FormState, 'isSubmitting' | 'hasChanges'>) {
  const addForm = useContext(ModalContext)?.addForm;
  const [question, setQuestion] = useState<Question>();
  const askToDiscard = useCallback<FormInModal['askToDiscard']>(
    (leave, stay) => setQuestion({ leave, stay }),
    [],
  );

  useEffect(
    () => addForm?.({ isSubmitting, hasChanges, askToDiscard }),
    [addForm, isSubmitting, hasChanges, askToDiscard],
  );

  return {
    /** Goes ahead at once if there is nothing to lose. */
    askToLeave: (leave: () => void) => (hasChanges ? askToDiscard(leave) : leave()),
    isAsking: question !== undefined,
    discard: () => {
      setQuestion(undefined);
      question?.leave();
    },
    keep: () => {
      setQuestion(undefined);
      question?.stay?.();
    },
  };
}
