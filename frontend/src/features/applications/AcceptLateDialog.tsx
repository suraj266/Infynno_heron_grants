import { acceptLateSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { acceptLateMutation } from '../../api/applications';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { TextAreaField } from '../../components/TextAreaField';
import { useOrganisationTime } from '../auth/useOrganisationTime';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/** Lets an application go to review although it came in after the round had closed. */
export function AcceptLateDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  // Both times by the same clock, or an application could seem to have come in on time.
  const organisationTime = useOrganisationTime();
  const { mutateAsync: acceptLate } = useMutation(acceptLateMutation);
  const form = useWorkflowForm({
    application,
    action: 'accept_late',
    toValues: () => ({ reason: '' }),
    schema: acceptLateSchema,
    send: acceptLate,
    describeResult: () => 'Accepted although it was late.',
    onDone,
  });

  return (
    <Dialog title="Accept late application" onClose={onClose}>
      <Form form={form} submitLabel="Accept" busyLabel="Accepting" onCancel={onClose}>
        <p>
          The round closed on {organisationTime(application.roundClosesAt)}, and this application
          was received on {organisationTime(application.receivedAt)}. Once you accept it, it can go
          to review like any other.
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
