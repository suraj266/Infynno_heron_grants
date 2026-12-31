import { API_KEY_ACCESS, createApiKeySchema, type CreatedApiKey } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { createApiKeyMutation } from '../../api/apiKeys';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { SelectField } from '../../components/SelectField';
import { TextField } from '../../components/TextField';
import { useForm } from '../../components/useForm';
import { API_KEY_ACCESS_LABELS } from '../../lib/labels';
import { CreatedKey } from './CreatedKey';

/** Makes an API key, and then shows it for the only time. */
export function NewApiKeyDrawer({ onClose }: { onClose: () => void }) {
  const { mutateAsync: createApiKey } = useMutation(createApiKeyMutation);
  const [created, setCreated] = useState<CreatedApiKey>();
  const form = useForm({
    // The one that can do less, so that nobody gives away more by accident.
    initialValues: { name: '', access: 'read' },
    schema: createApiKeySchema,
    onSubmit: async (body) => setCreated(await createApiKey(body)),
  });

  if (created) {
    return (
      <Drawer title={`Key for ${created.name}`} onClose={onClose}>
        <CreatedKey created={created} onDone={onClose} />
      </Drawer>
    );
  }
  return (
    <Drawer title="New key" onClose={onClose}>
      <Form form={form} submitLabel="Make key" busyLabel="Making" onCancel={onClose}>
        <TextField
          label="Name"
          hint="Who uses it, such as a partner. The history shows it next to what the key did."
          autoComplete="off"
          {...form.field('name')}
        />
        <SelectField
          label="Access"
          hint="Read is enough to follow applications. To send applications or record payments, a partner needs read and write."
          {...form.field('access')}
        >
          {API_KEY_ACCESS.map((access) => (
            <option key={access} value={access}>
              {API_KEY_ACCESS_LABELS[access]}
            </option>
          ))}
        </SelectField>
      </Form>
    </Drawer>
  );
}
