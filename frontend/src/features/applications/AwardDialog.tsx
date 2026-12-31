import {
  awardApplicationSchema,
  formatMoney,
  parseAmount,
  toAmountText,
  type Round,
} from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { awardApplicationMutation } from '../../api/applications';
import { ApiError } from '../../api/errors';
import { roundsQuery } from '../../api/rounds';
import { Button } from '../../components/Button';
import { DescriptionList, type Description } from '../../components/DescriptionList';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { TextField } from '../../components/TextField';
import styles from './AwardDialog.module.css';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/** Decides how much a scored application gets from the budget of its round. */
export function AwardDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  const {
    data: rounds,
    error,
    refetch,
  } = useQuery({
    ...roundsQuery,
    // Shown in the dialog, so that the application behind it stays.
    throwOnError: false,
  });
  return (
    <Dialog title="Award grant" onClose={onClose}>
      {rounds && (
        <AwardForm
          application={application}
          round={rounds.find(({ id }) => id === application.round.id)}
          onClose={onClose}
          onDone={onDone}
        />
      )}
      {!rounds && !error && <Loading />}
      {!rounds && error && <LoadingFailed error={error} onRetry={() => void refetch()} />}
    </Dialog>
  );
}

interface AwardFormProps extends WorkflowDialogProps {
  /** Undefined if the loaded rounds are older than the application's. */
  round: Round | undefined;
}

function AwardForm({ application, round, onClose, onDone }: AwardFormProps) {
  const { amountRequestedMinor: requested, finalScore } = application;
  const inCurrency = (minor: number) => formatMoney(minor, application.round.currency);
  const { mutateAsync: award, error } = useMutation(awardApplicationMutation);
  const form = useWorkflowForm({
    application,
    action: 'award',
    toValues: ({ amountRequestedMinor }) => ({
      amountMinor: amountRequestedMinor === null ? '' : toAmountText(amountRequestedMinor),
    }),
    schema: awardApplicationSchema,
    toBody: ({ amountMinor }) => ({ amountMinor: parseAmount(amountMinor) }),
    send: award,
    describeResult: ({ decision }) => `Awarded ${inCurrency(decision?.awardedMinor ?? 0)}.`,
    onDone,
  });
  const amount = form.field('amountMinor');

  // After a refusal the API's own number counts: others have awarded from this budget meanwhile.
  const leftAtRefusal = remainingBudgetIn(error);
  const left = leftAtRefusal ?? (round && round.budgetMinor - round.awardedMinor);
  const facts: Description[] = [];
  if (requested !== null) facts.push({ label: 'Requested', value: inCurrency(requested) });
  if (finalScore !== null) facts.push({ label: 'Score', value: finalScore });
  if (left !== undefined) {
    facts.push({ label: `Left in ${application.round.name}`, value: inCurrency(left) });
  }

  return (
    <Form form={form} submitLabel="Award" busyLabel="Awarding" onCancel={onClose}>
      <DescriptionList items={facts} />
      <div className={styles.amount}>
        <TextField
          {...amount}
          label="Amount to award"
          hint="Up to the amount requested. It can't be changed afterwards."
          prefix={application.round.currency}
          inputMode="decimal"
        />
        {leftAtRefusal !== undefined && leftAtRefusal > 0 && (
          <Button
            variant="secondary"
            size="small"
            onClick={() => amount.onChange(toAmountText(leftAtRefusal))}
          >
            Use the {inCurrency(leftAtRefusal)} that is left
          </Button>
        )}
      </div>
    </Form>
  );
}

/** How much of the budget was left when an award was refused for going over it. */
function remainingBudgetIn(error: Error | null): number | undefined {
  if (!(error instanceof ApiError) || error.code !== 'budget_exceeded') return undefined;
  const { remaining_minor: remaining } = error.details;
  return typeof remaining === 'number' ? remaining : undefined;
}
