import { updateProfileSchema } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { updateProfileMutation } from '../../api/profile';
import { Form } from '../../components/Form';
import { TimezoneField } from '../../components/TimezoneField';
import { useForm } from '../../components/useForm';
import { useCurrentUser } from '../auth/currentUser';

/** Changes the user's timezone. */
export function TimezoneForm() {
  const user = useCurrentUser();
  const { mutateAsync: updateProfile } = useMutation(updateProfileMutation);
  const form = useForm({
    initialValues: { timezone: user.timezone },
    schema: updateProfileSchema,
    onSubmit: updateProfile,
    successMessage: 'Timezone saved.',
  });

  return (
    <Form form={form} submitLabel="Save timezone" busyLabel="Saving">
      <TimezoneField label="Your timezone" current={user.timezone} {...form.field('timezone')} />
    </Form>
  );
}
