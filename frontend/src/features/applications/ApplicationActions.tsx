import type { ApplicationDetail, WorkflowAction } from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Ban,
  Banknote,
  Hand,
  Pencil,
  Send,
  UserRoundPlus,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { applicationQuery, pickUpApplicationMutation } from '../../api/applications';
import { ApiError, describeError } from '../../api/errors';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ReloadOffer } from '../../components/ReloadOffer';
import { useToast } from '../../components/toastContext';
import styles from './ApplicationActions.module.css';
import { AssignDialog } from './AssignDialog';
import { AwardDialog } from './AwardDialog';
import { DeclineDialog } from './DeclineDialog';
import { PaymentDialog } from './PaymentDialog';
import { SendToReviewDialog } from './SendToReviewDialog';
import type { WorkflowDialogProps } from './useWorkflowForm';

interface ActionButton {
  action: WorkflowAction;
  label: string;
  icon: LucideIcon;
  /** For actions that ask something first. */
  Dialog?: ComponentType<WorkflowDialogProps>;
}

/**
 * The buttons from most to least important. The first one that is possible is the main button.
 *
 * Accepting a late application isn't here. `ReviewPreparations` has the button for it, beside the
 * reason why it is needed.
 */
const BUTTONS: readonly ActionButton[] = [
  { action: 'pick_up', label: 'Pick up', icon: Hand },
  { action: 'send_to_review', label: 'Send to review', icon: Send, Dialog: SendToReviewDialog },
  { action: 'award', label: 'Award…', icon: Award, Dialog: AwardDialog },
  { action: 'record_payment', label: 'Record payment…', icon: Banknote, Dialog: PaymentDialog },
  { action: 'edit', label: 'Edit', icon: Pencil },
  { action: 'assign', label: 'Assign to…', icon: UserRoundPlus, Dialog: AssignDialog },
  { action: 'decline', label: 'Decline…', icon: Ban, Dialog: DeclineDialog },
];

interface ApplicationActionsProps {
  application: ApplicationDetail;
  onEdit: () => void;
  /** Called when the button that had focus is gone, because the application has changed. */
  onFocusLost: () => void;
}

/** A button for each thing this person can do with the application now. The API decides which. */
export function ApplicationActions({ application, onEdit, onFocusLost }: ApplicationActionsProps) {
  const { id, version, actions } = application;
  const client = useQueryClient();
  const showToast = useToast();
  const pickUp = useMutation(pickUpApplicationMutation);
  const [opened, setOpened] = useState<ActionButton>();
  const buttons = BUTTONS.filter(({ action }) => actions.includes(action));

  function start(button: ActionButton) {
    if (button.action === 'pick_up') {
      pickUp.mutate(
        { id, version },
        { onSuccess: () => showToast('Picked up. You can now correct its values.') },
      );
    } else if (button.action === 'edit') onEdit();
    else setOpened(button);
  }

  /** The dialog gives focus back to its button first, which is about to go away as well. */
  function finish() {
    flushSync(() => setOpened(undefined));
    onFocusLost();
  }

  /** After a refusal the page loads again, which can take the button for this dialog away. */
  function cancel() {
    if (opened && buttons.includes(opened)) setOpened(undefined);
    else finish();
  }

  if (buttons.length === 0 && !pickUp.error && !opened) return null;
  return (
    <div className={styles.box}>
      <div className={styles.buttons}>
        {buttons.map((button, position) => (
          <Button
            // Not the action. The next step then takes the place of the one before, so that
            // keyboard focus stays there.
            key={position}
            variant={position === 0 ? 'primary' : 'secondary'}
            icon={button.icon}
            isBusy={button.action === 'pick_up' && pickUp.isPending}
            busyLabel="Picking up"
            onClick={() => start(button)}
          >
            {button.label}
          </Button>
        ))}
      </div>
      {pickUp.error && (
        <Alert tone="error">
          {describeError(pickUp.error)}
          {isOutdated(pickUp.error) && (
            <ReloadOffer
              reload={() => client.fetchQuery(applicationQuery(id))}
              onReloaded={() => {
                pickUp.reset();
                onFocusLost();
              }}
            />
          )}
        </Alert>
      )}
      {opened?.Dialog && (
        <opened.Dialog application={application} onClose={cancel} onDone={finish} />
      )}
    </div>
  );
}

/** Whether the application isn't any more what the page shows, so loading it again helps. */
function isOutdated(error: Error): boolean {
  return error instanceof ApiError && error.status === 409;
}
