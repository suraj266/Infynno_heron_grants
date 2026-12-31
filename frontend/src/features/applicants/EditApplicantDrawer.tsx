import { updateApplicantSchema, type Applicant } from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { applicantQuery, updateApplicantMutation } from '../../api/applicants';
import { Drawer } from '../../components/Drawer';
import { Form } from '../../components/Form';
import { useVersionedForm } from '../../components/useVersionedForm';
import { can, useCurrentUser } from '../auth/currentUser';
import { ApplicantFields } from './ApplicantFields';
import { BankAccountForm } from './BankAccountForm';
import styles from './EditApplicantDrawer.module.css';

interface EditApplicantDrawerProps {
  /** The applicant as it was in the list. The drawer then keeps its own, newer copy. */
  applicant: Applicant;
  onClose: () => void;
}

/**
 * Changes an applicant's details, and separately their bank account. It stays open after saving,
 * because closing would lose what is typed in the other form.
 */
export function EditApplicantDrawer({ applicant, onClose }: EditApplicantDrawerProps) {
  const client = useQueryClient();
  const user = useCurrentUser();
  const [current, setCurrent] = useState(applicant);
  const { mutateAsync: updateApplicant } = useMutation(updateApplicantMutation);
  const form = useVersionedForm({
    record: applicant,
    toValues,
    schema: updateApplicantSchema,
    onSubmit: async (body) => {
      const saved = await updateApplicant({ id: applicant.id, ...body });
      setCurrent(saved);
      return saved;
    },
    loadLatest: async () => {
      const latest = await client.fetchQuery(applicantQuery(applicant.id));
      setCurrent(latest);
      return latest;
    },
    successMessage: 'Details saved.',
  });

  return (
    <Drawer title={current.name} onClose={onClose}>
      <div className={styles.sections}>
        <Form form={form} submitLabel="Save details" busyLabel="Saving">
          <ApplicantFields field={form.field} />
        </Form>
        {can(user, 'bank_accounts.change') && (
          <BankAccountForm applicant={current} onSaved={setCurrent} />
        )}
      </div>
    </Drawer>
  );
}

function toValues({ name, type }: Applicant) {
  return { name, type };
}
