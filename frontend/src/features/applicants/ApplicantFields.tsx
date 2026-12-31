import { APPLICANT_TYPE_LABELS, APPLICANT_TYPES } from '@heron/shared';
import { SelectField } from '../../components/SelectField';
import { TextField } from '../../components/TextField';
import type { FieldBinding } from '../../components/useForm';

interface ApplicantFieldsProps {
  /** Connects a field to the form it is in. */
  field: (name: 'name' | 'type') => FieldBinding;
}

/** The fields of an applicant, for adding one as well as for changing it. */
export function ApplicantFields({ field }: ApplicantFieldsProps) {
  const type = field('type');
  return (
    <>
      <TextField label="Name" autoComplete="off" {...field('name')} />
      <SelectField label="Type" {...type}>
        {type.value === '' && <option value="">Choose a type</option>}
        {APPLICANT_TYPES.map((option) => (
          <option key={option} value={option}>
            {APPLICANT_TYPE_LABELS[option]}
          </option>
        ))}
      </SelectField>
    </>
  );
}
