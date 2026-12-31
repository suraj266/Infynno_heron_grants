import { uploadApplicationSchema, type Round } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CalendarRange } from 'lucide-react';
import { useState } from 'react';
import { Navigate } from 'react-router';
import { z } from 'zod';
import { uploadApplicationMutation } from '../../api/applications';
import { roundsQuery } from '../../api/rounds';
import { Alert } from '../../components/Alert';
import { Drawer } from '../../components/Drawer';
import { EmptyState } from '../../components/EmptyState';
import { FileDrop } from '../../components/FileDrop';
import { Form } from '../../components/Form';
import { Loading } from '../../components/Loading';
import { SelectField } from '../../components/SelectField';
import { useToast } from '../../components/toastContext';
import { useForm } from '../../components/useForm';
import { usePageTitle } from '../../lib/usePageTitle';
import { useOrganisationTime } from '../auth/useOrganisationTime';
import { applicationPath, useCloseDrawer, useListLocation } from './listAddress';

const TITLE = 'Upload application';

/** Creates an application from a PDF. */
export function UploadDrawer() {
  usePageTitle(TITLE);
  const closeDrawer = useCloseDrawer();
  const { data: rounds } = useQuery(roundsQuery);

  return (
    <Drawer title={TITLE} onClose={closeDrawer}>
      {rounds === undefined && <Loading />}
      {rounds?.length === 0 && (
        <EmptyState icon={CalendarRange}>
          Every application belongs to a funding round, and there are none yet. An Admin can add
          one.
        </EmptyState>
      )}
      {rounds !== undefined && rounds.length > 0 && (
        <UploadForm rounds={rounds} onCancel={closeDrawer} />
      )}
    </Drawer>
  );
}

const uploadSchema = uploadApplicationSchema.extend({
  file: z.instanceof(File, { error: 'Choose a PDF' }),
});

interface UploadFormProps {
  /** At least one. */
  rounds: readonly Round[];
  onCancel: () => void;
}

function UploadForm({ rounds, onCancel }: UploadFormProps) {
  const organisationTime = useOrganisationTime();
  const { search, state } = useListLocation();
  const showToast = useToast();
  const { mutateAsync: upload, data: uploaded } = useMutation(uploadApplicationMutation);
  const openRounds = rounds.filter(({ isClosed }) => !isClosed);
  const closedRounds = rounds.filter(({ isClosed }) => isClosed);
  const [onlyOpenRound, ...otherOpenRounds] = openRounds;

  const [file, setFile] = useState<File | null>(null);
  const form = useForm({
    initialValues: {
      // With several open rounds, choosing one for people would make mistakes easy to miss.
      roundId: onlyOpenRound && otherOpenRounds.length === 0 ? String(onlyOpenRound.id) : '',
      // Fields hold text, so this is only the file's name.
      file: '',
    },
    schema: uploadSchema,
    toBody: ({ roundId }) => ({ roundId, file }),
    onSubmit: async (input) => {
      await upload(input);
      showToast('Application uploaded.');
    },
  });

  // Not done in `onSubmit`, which goes on after someone has left with the back button.
  if (uploaded) {
    return (
      <Navigate replace to={{ pathname: applicationPath(uploaded.id), search }} state={state} />
    );
  }

  const round = rounds.find(({ id }) => String(id) === form.values.roundId);
  const closingTime = round && organisationTime(round.closesAt);

  return (
    <Form form={form} submitLabel="Upload" busyLabel="Uploading" onCancel={onCancel}>
      <SelectField
        {...form.field('roundId')}
        label="Round"
        hint={round && !round.isClosed ? `Closes on ${closingTime}.` : undefined}
      >
        <option value="">Choose a round</option>
        <RoundOptions label="Open" rounds={openRounds} />
        <RoundOptions label="Closed" rounds={closedRounds} />
      </SelectField>
      <div role="status">
        {round?.isClosed && (
          <Alert tone="warning">
            This round closed on {closingTime}, so the application will be marked as late.
          </Alert>
        )}
      </div>
      <FileDrop
        label="Application form"
        error={form.field('file').error}
        file={file}
        onChange={(chosen) => {
          setFile(chosen);
          form.field('file').onChange(chosen.name);
        }}
      />
    </Form>
  );
}

function RoundOptions({ label, rounds }: { label: string; rounds: readonly Round[] }) {
  if (rounds.length === 0) return null;
  return (
    <optgroup label={label}>
      {rounds.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </optgroup>
  );
}
