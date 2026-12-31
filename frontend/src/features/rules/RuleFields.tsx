import {
  MATCH_MODE_WORDS,
  MATCH_MODES,
  MAX_REVIEWS,
  PRIORITIES,
  PRIORITY_LABELS,
  REVIEW_GROUP_LABELS,
  REVIEW_GROUPS,
  type MatchMode,
  type NamedRecord,
  type ReviewRule,
} from '@heron/shared';
import { Plus } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../../components/Button';
import { SectionLabel } from '../../components/SectionLabel';
import { SelectField } from '../../components/SelectField';
import { TextAreaField } from '../../components/TextAreaField';
import { TextField } from '../../components/TextField';
import type { FieldBinding } from '../../components/useForm';
import { ConditionFields } from './ConditionFields';
import { PeopleField } from './PeopleField';
import styles from './RuleFields.module.css';
import { RulePreviewSection } from './RulePreviewSection';
import {
  conditionsIn,
  matchModeIn,
  NEW_CONDITION,
  withConditions,
  type ConditionDraft,
  type RuleValues,
} from './ruleValues';

const MATCH_MODE_LABELS: Readonly<Record<MatchMode, string>> = {
  all: 'All conditions are true (AND)',
  any: 'At least one condition is true (OR)',
};

interface RuleFieldsProps {
  /** The form that the fields are in. */
  form: {
    values: RuleValues;
    field: (name: keyof RuleValues) => FieldBinding;
    change: (update: (current: RuleValues) => RuleValues) => void;
  };
  /** The rule that is being changed, for the names of its applicants and people. */
  rule?: ReviewRule;
}

/** The fields of a review rule, for adding one as well as for changing it. */
export function RuleFields({ form, rule }: RuleFieldsProps) {
  const { values, field } = form;
  return (
    <>
      <TextField label="Name" autoComplete="off" {...field('name')} />
      <Conditions form={form} knownApplicants={rule?.applicants ?? []} />
      <RulePreviewSection values={values} />
      <Outcome
        isDecline={values['outcome.type'] === 'decline'}
        hasNamedPeople={values['outcome.group'] === 'users'}
        field={field}
        named={rule?.outcome.type === 'require_reviews' ? rule.outcome.people : []}
      />
    </>
  );
}

interface ConditionsProps {
  form: RuleFieldsProps['form'];
  knownApplicants: readonly NamedRecord[];
}

/** The rows of conditions, and how they are combined. */
function Conditions({ form, knownApplicants }: ConditionsProps) {
  const titleId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  // The form only holds the ids. The names are needed as well, to show who was chosen.
  const [foundApplicants, setFoundApplicants] = useState<readonly NamedRecord[]>([]);
  const conditions = conditionsIn(form.values);
  const matchMode = matchModeIn(form.values);

  function changeTo(next: readonly ConditionDraft[]) {
    form.change((values) => withConditions(values, next));
  }

  function add() {
    // At once, because the new fields have to be there before one of them can get focus.
    flushSync(() => changeTo([...conditions, NEW_CONDITION]));
    listRef.current?.querySelector<HTMLElement>(':scope > li:last-child select')?.focus();
  }

  function remove(removed: ConditionDraft) {
    // Before the button that was used goes away, and focus with it.
    addButtonRef.current?.focus();
    changeTo(conditions.filter((condition) => condition !== removed));
  }

  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <SectionLabel as="h3" id={titleId}>
        Conditions
      </SectionLabel>
      <SelectField label="The rule matches when" {...form.field('matchMode')}>
        {MATCH_MODES.map((mode) => (
          <option key={mode} value={mode}>
            {MATCH_MODE_LABELS[mode]}
          </option>
        ))}
      </SelectField>
      <ul className={styles.conditions} ref={listRef}>
        {conditions.map((condition, index) => (
          // They have no id, and everything in a row comes from the form. So the place will do.
          <li key={index}>
            {index > 0 && <p className={styles.word}>{MATCH_MODE_WORDS[matchMode]}</p>}
            <ConditionFields
              condition={condition}
              index={index}
              field={form.field}
              onChange={(changed) =>
                changeTo(conditions.map((other) => (other === condition ? changed : other)))
              }
              onRemove={conditions.length > 1 ? () => remove(condition) : undefined}
              applicants={[...knownApplicants, ...foundApplicants]}
              onFindApplicant={(found) => setFoundApplicants((current) => [...current, found])}
            />
          </li>
        ))}
      </ul>
      <div>
        <Button ref={addButtonRef} variant="secondary" size="small" icon={Plus} onClick={add}>
          Add condition
        </Button>
      </div>
    </section>
  );
}

interface OutcomeProps {
  isDecline: boolean;
  /** Whether only certain people are asked for reviews. */
  hasNamedPeople: boolean;
  field: RuleFieldsProps['form']['field'];
  /** Who the rule names already. */
  named: readonly NamedRecord[];
}

/** What happens to an application that matches. */
function Outcome({ isDecline, hasNamedPeople, field, named }: OutcomeProps) {
  const titleId = useId();
  return (
    <section className={styles.section} aria-labelledby={titleId}>
      <SectionLabel as="h3" id={titleId}>
        Outcome
      </SectionLabel>
      <SelectField label="What the rule does" {...field('outcome.type')}>
        <option value="require_reviews">Ask for reviews</option>
        <option value="decline">Decline the application</option>
      </SelectField>
      {isDecline ? (
        <TextAreaField
          label="Reason"
          hint="Shown on every application that this rule declines."
          {...field('outcome.reason')}
        />
      ) : (
        <>
          <div className={styles.plan}>
            <SelectField label="Reviews" {...field('outcome.reviews')}>
              {Array.from({ length: MAX_REVIEWS }, (_, index) => index + 1).map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </SelectField>
            <SelectField label="Who reviews" {...field('outcome.group')}>
              {REVIEW_GROUPS.map((group) => (
                <option key={group} value={group}>
                  {REVIEW_GROUP_LABELS[group]}
                </option>
              ))}
            </SelectField>
            <SelectField label="Priority" {...field('outcome.priority')}>
              {PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {PRIORITY_LABELS[priority]}
                </option>
              ))}
            </SelectField>
          </div>
          {hasNamedPeople && <PeopleField named={named} {...field('outcome.userIds')} />}
        </>
      )}
    </section>
  );
}
