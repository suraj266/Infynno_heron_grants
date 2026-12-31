import { sendToReviewSchema, type ApplicationDetail } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { sendToReviewMutation } from '../../api/applications';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/** Asks before the review rules decide about an application, because that can't be undone. */
export function SendToReviewDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  const { mutateAsync: sendToReview } = useMutation(sendToReviewMutation);
  const form = useWorkflowForm({
    application,
    action: 'send_to_review',
    toValues: () => ({}),
    schema: sendToReviewSchema,
    send: sendToReview,
    describeResult: describeWhatRulesDecided,
    onDone,
  });

  return (
    <Dialog title="Send to review" onClose={onClose}>
      <Form form={form} submitLabel="Send to review" busyLabel="Sending" onCancel={onClose}>
        <p>
          Your organisation&apos;s review rules decide what happens next: how many reviews it needs
          and from whom, or that it is declined at once.
        </p>
        <p>After this, its values can&apos;t be changed, and you can&apos;t review it yourself.</p>
      </Form>
    </Dialog>
  );
}

function describeWhatRulesDecided({ state, decidingRule, reviewPlan }: ApplicationDetail): string {
  if (state === 'declined') return `Declined by the rule “${decidingRule?.name}”.`;
  const reviews = reviewPlan?.required;
  return `In review with ${reviews === 1 ? '1 review' : `${reviews} reviews`}.`;
}
