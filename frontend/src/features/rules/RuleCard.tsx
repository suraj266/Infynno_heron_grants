import {
  describeCondition,
  describeOutcome,
  MATCH_MODE_WORDS,
  type ReviewRule,
} from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react';
import { updateRuleMutation } from '../../api/rules';
import { Alert } from '../../components/Alert';
import { Card } from '../../components/Card';
import { IconButton } from '../../components/IconButton';
import { useCurrentUser } from '../auth/currentUser';
import { describeRefusal } from './describeRefusal';
import { OutcomeLine } from './OutcomeLine';
import styles from './RuleCard.module.css';
import { Switch } from './Switch';

interface RuleCardProps {
  rule: ReviewRule;
  isFirst: boolean;
  isLast: boolean;
  /** Moves the rule one place. Gets the button, which needs focus again after the move. */
  onMove: (step: -1 | 1, button: HTMLElement) => void;
  onEdit: () => void;
  onDelete: () => void;
}

/** One review rule: when it matches, what it does, and the buttons to change that. */
export function RuleCard({ rule, isFirst, isLast, onMove, onEdit, onDelete }: RuleCardProps) {
  const { organisation } = useCurrentUser();
  const switching = useMutation(updateRuleMutation);
  const { id, name, version, conditions, applicants, matchMode, outcome } = rule;
  // The switch follows at once, and goes back if the API refuses.
  const isOn = (switching.isPending ? switching.variables.enabled : undefined) ?? rule.enabled;
  const shortage = describeShortage(rule);

  function turn(enabled: boolean) {
    if (!switching.isPending) switching.mutate({ id, version, enabled });
  }

  return (
    <Card
      title={name}
      actions={
        <div className={styles.actions}>
          <Switch label={`Use ${name}`} isOn={isOn} onChange={turn} />
          <IconButton
            icon={ArrowUp}
            label={`Move ${name} up`}
            isDisabled={isFirst}
            onClick={({ currentTarget }) => onMove(-1, currentTarget)}
          />
          <IconButton
            icon={ArrowDown}
            label={`Move ${name} down`}
            isDisabled={isLast}
            onClick={({ currentTarget }) => onMove(1, currentTarget)}
          />
          <IconButton
            icon={Pencil}
            label={`Edit ${name}`}
            onClick={() => {
              switching.reset();
              onEdit();
            }}
          />
          <IconButton icon={Trash2} label={`Delete ${name}`} onClick={onDelete} />
        </div>
      }
    >
      <div className={styles.content}>
        <ul className={styles.conditions} aria-label="Conditions">
          {conditions.map((condition, index) => (
            <li key={index} className={styles.condition}>
              {index > 0 && <span className={styles.word}>{MATCH_MODE_WORDS[matchMode]}</span>}{' '}
              <span className={styles.chip}>
                {describeCondition(condition, { applicants, currency: organisation.currency })}
              </span>
            </li>
          ))}
        </ul>
        <OutcomeLine>{describeOutcome(outcome)}</OutcomeLine>
        {shortage !== undefined && <Alert tone="warning">{shortage}</Alert>}
        {switching.isError && <Alert tone="error">{describeRefusal(switching.error)}</Alert>}
      </div>
    </Card>
  );
}

/** What is wrong when too few of the people that a rule names can still give a review. */
function describeShortage({ outcome, unavailableUserIds }: ReviewRule): string | undefined {
  if (outcome.type === 'decline') return undefined;
  const { people, reviews } = outcome;
  const left = people.length - unavailableUserIds.length;
  if (unavailableUserIds.length === 0 || left >= reviews) return undefined;

  const gone = people.filter(({ id }) => unavailableUserIds.includes(id)).map(({ name }) => name);
  const names = new Intl.ListFormat('en-GB').format(gone);
  return (
    `${names} can't give reviews any more, so ${left === 0 ? 'nobody is' : `only ${left} of these people is`} ` +
    `left for ${reviews === 1 ? '1 review' : `${reviews} reviews`}. Edit the rule to choose someone else.`
  );
}
