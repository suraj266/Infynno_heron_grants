import { useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { Alert } from './Alert';
import { Button } from './Button';
import styles from './Form.module.css';
import { ReloadOffer } from './ReloadOffer';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import type { FormState } from './useForm';
import { useUnsavedChanges } from './useUnsavedChanges';

interface FormProps {
  form: FormState;
  submitLabel: string;
  /** Replaces the label while the request is on its way, such as "Saving". */
  busyLabel: string;
  /** Adds a Cancel button, for a form in a dialog. It asks first if something would be lost. */
  onCancel?: () => void;
  /** The fields. */
  children: ReactNode;
}

/** The layout of every form: its fields, the result of the last submit, and the button. */
export function Form({ form, submitLabel, busyLabel, onCancel, children }: FormProps) {
  const formRef = useRef<HTMLFormElement>(null);
  const { isSubmitting, refusals, isOutdated, reload } = form;
  const { askToLeave, isAsking, discard, keep } = useUnsavedChanges(form);

  useEffect(() => {
    if (refusals > 0) focusFirst(formRef.current, '[aria-invalid="true"]');
  }, [refusals]);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void form.submit();
  }

  const reloadOffer = reload && (
    <ReloadOffer
      reload={reload}
      onReloaded={() => focusFirst(formRef.current, 'input, select, textarea')}
    >
      {form.hasChanges && (
        <p>
          What you typed is still here. Reloading replaces it, so copy anything you want to keep
          first.
        </p>
      )}
    </ReloadOffer>
  );

  return (
    <>
      {/* The browser's own validation bubbles would hide the shared schema's messages. */}
      <form ref={formRef} className={styles.form} noValidate onSubmit={handleSubmit}>
        {children}
        {form.error && (
          <Alert tone="error">
            {form.error}
            {reloadOffer}
          </Alert>
        )}
        <div role="status" className={styles.status}>
          {isOutdated && !form.error && (
            <Alert tone="warning">
              This has changed since you opened it.
              {reloadOffer}
            </Alert>
          )}
          {form.successMessage && <Alert tone="success">{form.successMessage}</Alert>}
        </div>
        <div className={styles.buttons}>
          <Button type="submit" isBusy={isSubmitting} busyLabel={busyLabel}>
            {submitLabel}
          </Button>
          {onCancel && (
            <Button
              variant="secondary"
              // It wouldn't stop the request, and a refusal would have no place to be shown.
              isDisabled={isSubmitting}
              onClick={() => askToLeave(onCancel)}
            >
              Cancel
            </Button>
          )}
        </div>
      </form>
      {isAsking && <UnsavedChangesDialog onDiscard={discard} onKeep={keep} />}
    </>
  );
}

function focusFirst(form: HTMLFormElement | null, selector: string): void {
  form?.querySelector<HTMLElement>(selector)?.focus();
}
