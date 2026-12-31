import { toAmountText, updateRoundSchema, type Round } from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { roundsQuery, updateRoundMutation } from '../../api/rounds';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useToast } from '../../components/toastContext';
import { useVersionedForm } from '../../components/useVersionedForm';
import { RoundFields } from './RoundFields';
import { toRoundBody, type RoundValues } from './roundValues';

interface EditRoundDrawerProps {
  round: Round;
  onClose: () => void;
}

/** Changes a funding round. */
export function EditRoundDrawer({ round, onClose }: EditRoundDrawerProps) {
  const client = useQueryClient();
  const { mutateAsync: updateRound } = useMutation(updateRoundMutation);
  const showToast = useToast();
  // Reloading can bring a new name.
  const [title, setTitle] = useState(round.name);
  const form = useVersionedForm({
    record: round,
    toValues,
    schema: updateRoundSchema,
    toBody: toRoundBody,
    onSubmit: async (body) => {
      const saved = await updateRound({ id: round.id, ...body });
      showToast(`${saved.name} saved.`);
      onClose();
      return saved;
    },
    loadLatest: async () => {
      const rounds = await client.fetchQuery(roundsQuery);
      const latest = rounds.find(({ id }) => id === round.id);
      if (latest) setTitle(latest.name);
      return latest;
    },
  });

  return (
    <Drawer title={title} onClose={onClose}>
      <Form form={form} submitLabel="Save round" busyLabel="Saving" onCancel={onClose}>
        <RoundFields field={form.field} currency={round.currency}>
          <p>
            A new closing time has to be in the future. Applications that are late now will then
            count as on time.
          </p>
        </RoundFields>
      </Form>
    </Drawer>
  );
}

function toValues({ name, budgetMinor, closesOn, closesTime }: Round): RoundValues {
  return { name, budgetMinor: toAmountText(budgetMinor), closesOn, closesTime };
}
