import { toAmountText, updateRoundSchema, type Round } from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { roundsQuery, updateRoundMutation } from '../../api/rounds';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useToast } from '../../components/toastContext';
import { useVersionedForm } from '../../components/useVersionedForm';
import { RoundFields } from './RoundFields';
import { useCurrentUser } from '../auth/currentUser';
import { toRoundBody, withFutureClosing, type RoundValues } from './roundValues';

interface EditRoundDrawerProps {
  round: Round;
  onClose: () => void;
}

/** Changes a funding round. */
export function EditRoundDrawer({ round, onClose }: EditRoundDrawerProps) {
  const client = useQueryClient();
  const { organisation } = useCurrentUser();
  const { mutateAsync: updateRound } = useMutation(updateRoundMutation);
  const showToast = useToast();
  // What the fields were filled from. Reloading can bring a new name or closing time.
  const [saved, setSaved] = useState(round);
  const form = useVersionedForm({
    record: round,
    toValues,
    schema: withFutureClosing(updateRoundSchema, organisation.timezone, saved),
    toBody: toRoundBody,
    onSubmit: async (body) => {
      const updated = await updateRound({ id: round.id, ...body });
      showToast(`${updated.name} saved.`);
      onClose();
      return updated;
    },
    loadLatest: async () => {
      const rounds = await client.fetchQuery(roundsQuery);
      const latest = rounds.find(({ id }) => id === round.id);
      if (latest) setSaved(latest);
      return latest;
    },
  });

  return (
    <Drawer title={saved.name} onClose={onClose}>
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
