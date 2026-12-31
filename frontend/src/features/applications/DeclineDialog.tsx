import { declineApplicationSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { declineApplicationMutation } from '../../api/applications';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { TextAreaField } from '../../components/TextAreaField';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/** Ends an application without a grant, as ineligible or after its reviews. */
export function DeclineDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  const { mutateAsync: decline } = useMutation(declineApplicationMutation);
  const form = useWorkflowForm({
    application,
    action: 'decline',
    toValues: () => ({ reason: '' }),
    schema: declineApplicationSchema,
    send: decline,
    describeResult: () => 'Application declined.',
    onDone,
  });

  return (
    <Dialog title="Decline application" onClose={onClose}>
      <Form form={form} submitLabel="Decline" busyLabel="Declining" onCancel={onClose}>
        <p>
          This is final: a declined application can&apos;t go to review or get a grant any more.
        </p>
        <TextAreaField
          {...form.field('reason')}
          label="Reason"
          hint="Anyone who can open the application can read it."
        />
      </Form>
    </Dialog>
  );
}
