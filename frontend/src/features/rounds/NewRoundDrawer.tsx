import { createRoundSchema, type OrganisationSettings } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createRoundMutation } from '../../api/rounds';
import { settingsQuery } from '../../api/settings';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { Loading } from '../../components/Loading';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { RoundFields } from './RoundFields';
import { toRoundBody, withFutureClosing } from './roundValues';

/** Adds a funding round, starting from the organisation's currency and usual closing time. */
export function NewRoundDrawer({ onClose }: { onClose: () => void }) {
  const { data: settings } = useQuery(settingsQuery);

  return (
    <Drawer title="New round" onClose={onClose}>
      {settings ? <NewRoundForm settings={settings} onClose={onClose} /> : <Loading />}
    </Drawer>
  );
}

interface NewRoundFormProps {
  settings: OrganisationSettings;
  onClose: () => void;
}

function NewRoundForm({ settings, onClose }: NewRoundFormProps) {
  const { mutateAsync: createRound } = useMutation(createRoundMutation);
  const showToast = useToast();
  const form = useForm({
    initialValues: {
      name: '',
      budgetMinor: '',
      closesOn: '',
      closesTime: settings.defaultClosingTime,
    },
    schema: withFutureClosing(createRoundSchema, settings.timezone),
    toBody: toRoundBody,
    onSubmit: async (body) => {
      const { name } = await createRound(body);
      showToast(`${name} added.`);
      onClose();
    },
  });

  return (
    <Form form={form} submitLabel="Add round" busyLabel="Adding" onCancel={onClose}>
      <RoundFields field={form.field} currency={settings.currency} />
    </Form>
  );
}
