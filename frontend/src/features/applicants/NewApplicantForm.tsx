import { createApplicantSchema, type Applicant } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { createApplicantMutation } from '../../api/applicants';
import { Form } from '../../components/Form';
import { useForm } from '../../components/useForm';
import { ApplicantFields } from './ApplicantFields';

interface NewApplicantFormProps {
  /** What the name field starts with. */
  name?: string;
  onAdded: (applicant: Applicant) => void;
  onCancel: () => void;
}

/** Adds an applicant, from the list of applicants as well as from an application. */
export function NewApplicantForm({ name = '', onAdded, onCancel }: NewApplicantFormProps) {
  const { mutateAsync: createApplicant } = useMutation(createApplicantMutation);
  const form = useForm({
    initialValues: { name, type: '' },
    schema: createApplicantSchema,
    onSubmit: async (body) => onAdded(await createApplicant(body)),
  });

  return (
    <Form form={form} submitLabel="Add applicant" busyLabel="Adding" onCancel={onCancel}>
      <ApplicantFields field={form.field} />
    </Form>
  );
}
