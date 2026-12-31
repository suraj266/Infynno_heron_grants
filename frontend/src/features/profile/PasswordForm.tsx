import { updateProfileSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { updateProfileMutation } from '../../api/profile';
import { Form } from '../../components/Form';
import { PasswordField } from '../../components/PasswordField';
import { useForm } from '../../components/useForm';
import { useCurrentUser } from '../auth/currentUser';

/** Changes the user's password, after asking for the current one. */
export function PasswordForm() {
  const user = useCurrentUser();
  const { mutateAsync: updateProfile } = useMutation(updateProfileMutation);
  const form = useForm({
    initialValues: { 'password.current': '', 'password.next': '' },
    schema: updateProfileSchema,
    toBody: (values) => ({
      password: { current: values['password.current'], next: values['password.next'] },
    }),
    onSubmit: updateProfile,
    successMessage: 'Password changed.',
    clearsOnSuccess: true,
  });

  return (
    <Form form={form} submitLabel="Change password" busyLabel="Changing">
      {/* Tells password managers which saved login to update. */}
      <input type="text" autoComplete="username" value={user.email} readOnly hidden />
      <PasswordField
        label="Current password"
        autoComplete="current-password"
        {...form.field('password.current')}
      />
      <PasswordField
        label="New password"
        hint="At least 10 characters."
        autoComplete="new-password"
        {...form.field('password.next')}
      />
    </Form>
  );
}
