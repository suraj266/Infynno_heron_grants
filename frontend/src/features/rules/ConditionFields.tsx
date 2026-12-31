import {
  APPLICANT_TYPE_LABELS,
  APPLICANT_TYPES,
  OPERATORS_OF_FIELD,
  PROGRAMME_LABELS,
  PROGRAMMES,
  RULE_FIELD_LABELS,
  RULE_FIELDS,
  RULE_OPERATOR_LABELS,
  type NamedRecord,
  type RuleField,
  type RuleOperator,
} from '@heron/shared';
import { X } from 'lucide-react';
import { useId } from 'react';
import { IconButton } from '../../components/IconButton';
import { SelectField } from '../../components/SelectField';
import { TextField } from '../../components/TextField';
import type { FieldBinding } from '../../components/useForm';
import { useCurrentUser } from '../auth/currentUser';
import { ApplicantsField } from './ApplicantsField';
import { CheckboxesField, type CheckboxOption } from '../../components/CheckboxesField';
import styles from './ConditionFields.module.css';
import { withField, withOperator, type ConditionDraft, type RuleValues } from './ruleValues';

interface ConditionFieldsProps {
  condition: ConditionDraft;
  /** The place in the list of conditions, from 0. */
  index: number;
  /** Connects a field to the form it is in. */
  field: (name: keyof RuleValues) => FieldBinding;
  onChange: (condition: ConditionDraft) => void;
  /** Left out for the only condition, because a rule needs at least one. */
  onRemove?: () => void;
  /** The names of applicants that the rule can mention. */
  applicants: readonly NamedRecord[];
  onFindApplicant: (applicant: NamedRecord) => void;
}

/** One condition of a rule: what it looks at, how it compares, and with which value. */
export function ConditionFields({
  condition,
  index,
  field,
  onChange,
  onRemove,
  applicants,
  onFindApplicant,
}: ConditionFieldsProps) {
  const titleId = useId();
  const title = `Condition ${index + 1}`;
  const operators: readonly RuleOperator[] = OPERATORS_OF_FIELD[condition.field];
  const isSeveral = condition.operator === 'is_one_of';

  return (
    <div className={styles.condition} role="group" aria-labelledby={titleId}>
      <div className={styles.heading}>
        <h4 className={styles.title} id={titleId}>
          {title}
        </h4>
        {onRemove && (
          <IconButton icon={X} label={`Remove condition ${index + 1}`} onClick={onRemove} />
        )}
      </div>
      <div className={styles.fields}>
        <SelectField
          {...field(`conditions.${index}.field`)}
          label="What to look at"
          isLabelHidden
          onChange={(text) => {
            const chosen = RULE_FIELDS.find((option) => option === text);
            if (chosen) onChange(withField(condition, chosen));
          }}
        >
          {RULE_FIELDS.map((option) => (
            <option key={option} value={option}>
              {RULE_FIELD_LABELS[option]}
            </option>
          ))}
        </SelectField>
        <SelectField
          {...field(`conditions.${index}.operator`)}
          label="How to compare"
          isLabelHidden
          onChange={(text) => {
            const chosen = operators.find((option) => option === text);
            if (chosen) onChange(withOperator(condition, chosen));
          }}
        >
          {operators.map((option) => (
            <option key={option} value={option}>
              {RULE_OPERATOR_LABELS[option]}
            </option>
          ))}
        </SelectField>
        <div className={isSeveral ? styles.wide : styles.value}>
          <ValueField
            {...field(`conditions.${index}.value`)}
            about={condition.field}
            isSeveral={isSeveral}
            applicants={applicants}
            onFindApplicant={onFindApplicant}
          />
        </div>
      </div>
    </div>
  );
}

interface ValueFieldProps extends FieldBinding {
  about: RuleField;
  /** Whether the condition compares with a list. */
  isSeveral: boolean;
  applicants: readonly NamedRecord[];
  onFindApplicant: (applicant: NamedRecord) => void;
}

/** The control that fits both the field of a condition and how it compares. */
function ValueField({
  about,
  isSeveral,
  applicants,
  onFindApplicant,
  ...binding
}: ValueFieldProps) {
  const { organisation } = useCurrentUser();

  switch (about) {
    case 'amount':
      return (
        <TextField
          {...binding}
          label={isSeveral ? 'Amounts' : 'Amount'}
          isLabelHidden
          hint={isSeveral ? 'Separate amounts with a semicolon: 5,000; 10,000' : undefined}
          prefix={organisation.currency}
          // The number keys of a phone have no semicolon.
          inputMode={isSeveral ? 'text' : 'decimal'}
          autoComplete="off"
        />
      );
    case 'programme':
      return (
        <ChoiceField
          {...binding}
          label={RULE_FIELD_LABELS.programme}
          placeholder="Choose a programme"
          isSeveral={isSeveral}
          options={PROGRAMMES.map((value) => ({ value, label: PROGRAMME_LABELS[value] }))}
        />
      );
    case 'applicant_type':
      return (
        <ChoiceField
          {...binding}
          label={RULE_FIELD_LABELS.applicant_type}
          placeholder="Choose a type"
          isSeveral={isSeveral}
          options={APPLICANT_TYPES.map((value) => ({
            value,
            label: APPLICANT_TYPE_LABELS[value],
          }))}
        />
      );
    case 'applicant':
      return (
        <ApplicantsField
          {...binding}
          label={RULE_FIELD_LABELS.applicant}
          isLabelHidden
          isSeveral={isSeveral}
          known={applicants}
          onFind={onFindApplicant}
        />
      );
  }
}

interface ChoiceFieldProps extends FieldBinding {
  label: string;
  /** Stands in the list while nothing is chosen. */
  placeholder: string;
  isSeveral: boolean;
  options: readonly CheckboxOption[];
}

/** One or several values from a fixed list. */
function ChoiceField({ isSeveral, placeholder, options, ...field }: ChoiceFieldProps) {
  if (isSeveral) return <CheckboxesField {...field} isLabelHidden options={options} />;
  return (
    <SelectField {...field} isLabelHidden>
      <option value="">{placeholder}</option>
      {options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </SelectField>
  );
}
