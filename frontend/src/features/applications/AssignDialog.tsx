import { assignApplicationSchema, canProcessApplications, type User } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { assignApplicationMutation } from '../../api/applications';
import { usersQuery } from '../../api/users';
import { Dialog } from '../../components/Dialog';
import { Form } from '../../components/Form';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { ROLE_LABELS } from '../../lib/labels';
import { PersonField } from '../users/PersonField';
import { personIdSchema } from '../users/personId';
import { useWorkflowForm, type WorkflowDialogProps } from './useWorkflowForm';

/** Makes another person responsible for an application. */
export function AssignDialog({ application, onClose, onDone }: WorkflowDialogProps) {
  const {
    data: users,
    error,
    refetch,
  } = useQuery({
    ...usersQuery,
    // Shown in the dialog, so that the application behind it stays.
    throwOnError: false,
  });
  return (
    <Dialog title="Assign application" onClose={onClose}>
      {users && (
        <AssignForm application={application} users={users} onClose={onClose} onDone={onDone} />
      )}
      {!users && !error && <Loading />}
      {!users && error && <LoadingFailed error={error} onRetry={() => void refetch()} />}
    </Dialog>
  );
}

const assignSchema = assignApplicationSchema.extend({ officerId: personIdSchema });

interface AssignFormProps extends WorkflowDialogProps {
  users: User[];
}

function AssignForm({ application, users, onClose, onDone }: AssignFormProps) {
  const { assignedOfficer } = application;
  const { mutateAsync: assign } = useMutation(assignApplicationMutation);
  const form = useWorkflowForm({
    application,
    action: 'assign',
    toValues: () => ({ officerId: '' }),
    schema: assignSchema,
    send: assign,
    describeResult: (assigned) => `Assigned to ${assigned.assignedOfficer?.name}.`,
    onDone,
  });
  const candidates = users
    .filter((user) => canProcessApplications(user) && user.id !== assignedOfficer?.id)
    .map(({ id, name, role }) => ({ id, name: `${name} (${ROLE_LABELS[role]})` }));

  return (
    <Form form={form} submitLabel="Assign" busyLabel="Assigning" onCancel={onClose}>
      <PersonField
        {...form.field('officerId')}
        label="Assign to"
        hint={assignedOfficer ? `Now with ${assignedOfficer.name}.` : undefined}
        people={candidates}
      />
    </Form>
  );
}
