import type { NamedRecord } from '@heron/shared';
import { SelectField } from '../../components/SelectField';
import type { FieldBinding } from '../../components/useForm';

interface PersonFieldProps extends FieldBinding {
  label: string;
  hint?: string;
  people: readonly NamedRecord[];
}

/** A choice of one person. Check it with `personIdSchema`. */
export function PersonField({ people, ...field }: PersonFieldProps) {
  return (
    <SelectField {...field}>
      <option value="">Choose a person</option>
      {people.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </SelectField>
  );
}
