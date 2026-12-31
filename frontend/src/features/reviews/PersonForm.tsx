import type { NamedRecord } from '@heron/shared';
import { z } from 'zod';
import { Form } from '../../components/Form';
import { useForm } from '../../components/useForm';
import { PersonField } from '../users/PersonField';
import { personIdSchema } from '../users/personId';

const personSchema = z.object({ personId: personIdSchema });

interface PersonFormProps {
  /** At least one. */
  candidates: readonly NamedRecord[];
  label: string;
  hint: string;
  submitLabel: string;
  busyLabel: string;
  /** Does what the form is for. The form shows whatever error it rejects with. */
  onChoose: (person: NamedRecord) => Promise<void>;
  /** Called when it is done, and when someone cancels. */
  onClose: () => void;
}

/** Asks which person should review an application. */
export function PersonForm({
  candidates,
  label,
  hint,
  submitLabel,
  busyLabel,
  onChoose,
  onClose,
}: PersonFormProps) {
  const form = useForm({
    initialValues: { personId: '' },
    schema: personSchema,
    onSubmit: async ({ personId }) => {
      const person = candidates.find(({ id }) => id === personId);
      if (person) await onChoose(person);
      onClose();
    },
  });

  return (
    <Form form={form} submitLabel={submitLabel} busyLabel={busyLabel} onCancel={onClose}>
      <PersonField {...form.field('personId')} label={label} hint={hint} people={candidates} />
    </Form>
  );
}
