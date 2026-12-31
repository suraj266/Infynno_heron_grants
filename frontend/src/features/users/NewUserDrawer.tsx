import { createUserSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { createUserMutation } from '../../api/users';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { FirstPasswordField } from './FirstPasswordField';
import { RoleField } from './RoleField';

/** Adds a user, who can sign in at once with the password the Admin chose. */
export function NewUserDrawer({ onClose }: { onClose: () => void }) {
  const { mutateAsync: createUser } = useMutation(createUserMutation);
  const showToast = useToast();
  const form = useForm({
    // The role with the least access, so that nobody gets more by accident.
    initialValues: { name: '', email: '', role: 'reviewer', password: '' },
    schema: createUserSchema,
    onSubmit: async (body) => {
      const { name } = await createUser(body);
      showToast(`${name} can sign in now.`);
      onClose();
    },
  });

  return (
    <Drawer title="New user" onClose={onClose}>
      <Form form={form} submitLabel="Add user" busyLabel="Adding" onCancel={onClose}>
        {/* About someone else, so the browser's own suggestions would only be in the way. */}
        <TextField label="Name" autoComplete="off" {...form.field('name')} />
        <TextField
          label="Email"
          hint="They sign in with it, and get their notifications there. It can't be changed later."
          type="email"
          autoComplete="off"
          {...form.field('email')}
        />
        <RoleField {...form.field('role')} />
        <FirstPasswordField {...form.field('password')} />
      </Form>
    </Drawer>
  );
}
