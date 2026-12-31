import {
  type Applicant,
  type ApplicationDetail,
  PROGRAMME_LABELS,
  PROGRAMMES,
  updateApplicationSchema,
} from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  applicationQuery,
  documentAddress,
  updateApplicationMutation,
} from '../../api/applications';
import { AttachmentCard } from '../../components/AttachmentCard';
import { DateField } from '../../components/DateField';
import { Form } from '../../components/Form';
import { SelectField } from '../../components/SelectField';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/toastContext';
import { useVersionedForm } from '../../components/useVersionedForm';
import { APPLICATION_FIELD_LABELS } from '../../lib/labels';
import { AddApplicantDialog } from './AddApplicantDialog';
import { ApplicantField } from './ApplicantField';
import { toFieldValues, toUpdate } from './applicationForm';
import styles from './EditForm.module.css';
import { PdfViewer } from './PdfViewer';

interface EditFormProps {
  application: ApplicationDetail;
  /** Leaves the form, either because everything is saved or because nothing should be. */
  onDone: () => void;
}

/** Corrects an application's values, with the PDF beside them where there is room. */
export function EditForm({ application, onDone }: EditFormProps) {
  const { id, round, document } = application;
  const client = useQueryClient();
  const showToast = useToast();
  const { mutateAsync: update } = useMutation(updateApplicationMutation);
  const [isAddingApplicant, setIsAddingApplicant] = useState(false);
  // The form only holds the id. The name is needed as well, to show who was chosen.
  const [chosenApplicant, setChosenApplicant] = useState<Pick<Applicant, 'id' | 'name' | 'type'>>();

  const form = useVersionedForm({
    record: application,
    toValues: toFieldValues,
    schema: updateApplicationSchema,
    toBody: toUpdate,
    onSubmit: async (body) => {
      const saved = await update({ id, ...body });
      showToast('Changes saved.');
      onDone();
      return saved;
    },
    loadLatest: () => client.fetchQuery(applicationQuery(id)),
  });
  const applicantFieldRef = useRef<{ focus: () => void }>(null);

  const applicant = [chosenApplicant, application.applicant].find(
    (candidate) => candidate && String(candidate.id) === form.values.applicantId,
  );

  function chooseApplicant(chosen: typeof chosenApplicant) {
    setChosenApplicant(chosen);
    form.field('applicantId').onChange(chosen ? String(chosen.id) : '');
  }

  /** The button that opened the dialog goes away with this, so focus needs a new place. */
  function linkAddedApplicant(added: Applicant) {
    flushSync(() => {
      chooseApplicant(added);
      setIsAddingApplicant(false);
    });
    applicantFieldRef.current?.focus();
  }

  return (
    <div className={styles.editor}>
      <div className={styles.form}>
        <div className={styles.attachment}>
          <AttachmentCard {...document} href={documentAddress(id)} />
        </div>
        <Form form={form} submitLabel="Save changes" busyLabel="Saving" onCancel={onDone}>
          <ApplicantField
            ref={applicantFieldRef}
            applicant={applicant}
            nameInDocument={application.applicantName ?? ''}
            error={form.field('applicantId').error}
            onChange={chooseApplicant}
            onAdd={() => setIsAddingApplicant(true)}
          />
          <TextField
            {...form.field('applicantName')}
            label={APPLICATION_FIELD_LABELS.applicantName}
            hint="As it is written in the PDF."
          />
          <TextField
            {...form.field('charityNumber')}
            label={APPLICATION_FIELD_LABELS.charityNumber}
          />
          <TextField
            {...form.field('projectTitle')}
            label={APPLICATION_FIELD_LABELS.projectTitle}
          />
          <div className={styles.pair}>
            <TextField
              {...form.field('amountRequestedMinor')}
              label={APPLICATION_FIELD_LABELS.amountRequestedMinor}
              prefix={round.currency}
              inputMode="decimal"
            />
            <SelectField {...form.field('programme')} label={APPLICATION_FIELD_LABELS.programme}>
              <option value="">Not known</option>
              {PROGRAMMES.map((programme) => (
                <option key={programme} value={programme}>
                  {PROGRAMME_LABELS[programme]}
                </option>
              ))}
            </SelectField>
            <DateField
              {...form.field('projectStartDate')}
              label={APPLICATION_FIELD_LABELS.projectStartDate}
            />
            <TextField
              {...form.field('durationMonths')}
              label="Duration in months"
              inputMode="numeric"
            />
          </div>
          <TextField
            {...form.field('contactEmail')}
            type="email"
            label={APPLICATION_FIELD_LABELS.contactEmail}
          />
        </Form>
      </div>
      <div className={styles.viewer}>
        <PdfViewer application={application} />
      </div>

      {/* Outside the form, because a form can't contain another one. */}
      {isAddingApplicant && (
        <AddApplicantDialog
          name={form.values.applicantName}
          onAdded={linkAddedApplicant}
          onClose={() => setIsAddingApplicant(false)}
        />
      )}
    </div>
  );
}
