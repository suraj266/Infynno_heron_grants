import { updateUserSchema, type User } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { CalendarPlus, Mail } from 'lucide-react';
import { updateUserMutation } from '../../api/users';
import { DescriptionList } from '../../components/DescriptionList';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { formatDate } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import styles from './EditUserDrawer.module.css';
import { RoleField } from './RoleField';
import { UserAccess } from './UserAccess';

interface EditUserDrawerProps {
  user: User;
  onClose: () => void;
}

/** Changes a user's name or role, or whether they can sign in. */
export function EditUserDrawer({ user, onClose }: EditUserDrawerProps) {
  const { timezone } = useCurrentUser();
  const { mutateAsync: updateUser } = useMutation(updateUserMutation);
  const showToast = useToast();
  const form = useForm({
    initialValues: { name: user.name, role: user.role },
    schema: updateUserSchema,
    // Only what was changed here. Users have no version, so sending the rest as it was when the
    // drawer opened would undo what another Admin has done since.
    toBody: ({ name, role }) => ({
      name: name === user.name ? undefined : name,
      role: role === user.role ? undefined : role,
    }),
    onSubmit: async (body) => {
      const { name } = await updateUser({ id: user.id, ...body });
      showToast(`${name} saved.`);
      onClose();
    },
  });

  async function submit() {
    if (form.hasChanges) await form.submit();
    // The API refuses a request that changes nothing, and there is nothing to save anyway.
    else onClose();
  }

  return (
    <Drawer title={user.name} onClose={onClose}>
      <div className={styles.sections}>
        <DescriptionList
          items={[
            { icon: Mail, label: 'Email', value: user.email },
            { icon: CalendarPlus, label: 'Added', value: formatDate(user.createdAt, timezone) },
          ]}
        />
        <Form
          form={{ ...form, submit }}
          submitLabel="Save user"
          busyLabel="Saving"
          onCancel={onClose}
        >
          <TextField label="Name" autoComplete="off" {...form.field('name')} />
          <RoleField
            hint="A new role works at once. Reviews they haven't finished go back to their group."
            {...form.field('role')}
          />
        </Form>
        <UserAccess user={user} onChanged={onClose} />
      </div>
    </Drawer>
  );
}
