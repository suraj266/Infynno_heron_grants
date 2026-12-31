import { describeOutcome, type ReviewRule } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { Flag } from 'lucide-react';
import { useRef, useState } from 'react';
import { deleteRuleMutation, orderRulesMutation } from '../../api/rules';
import { Alert } from '../../components/Alert';
import { Card } from '../../components/Card';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/toastContext';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { describeRefusal } from './describeRefusal';
import { OutcomeLine } from './OutcomeLine';
import { RuleCard } from './RuleCard';
import styles from './RuleList.module.css';
import { DEFAULT_OUTCOME } from './ruleValues';

interface RuleListProps {
  /** In the order in which they are checked. */
  rules: readonly ReviewRule[];
  onEdit: (rule: ReviewRule) => void;
}

/** The review rules as numbered cards, and what happens when none of them matches. */
export function RuleList({ rules, onEdit }: RuleListProps) {
  const ordering = useMutation(orderRulesMutation);
  const { mutateAsync: deleteRule } = useMutation(deleteRuleMutation);
  const showToast = useToast();
  const [deleting, setDeleting] = useState<ReviewRule>();
  // Read out after a move, because only the eye sees a card change its place.
  const [announcement, setAnnouncement] = useState('');

  // A rule moves at once, and goes back if the API refuses.
  const shown = ordering.isPending ? inOrder(rules, ordering.variables.ruleIds) : rules;
  const listRef = useRef<HTMLOListElement>(null);
  const focusAfterChange = useFocusAfterChange(
    `${shown.map(({ id }) => id).join()} ${deleting?.id}`,
  );

  function move(rule: ReviewRule, step: -1 | 1, button: HTMLElement) {
    // One at a time, so that every order that is sent starts from the one before it.
    if (ordering.isPending) return;
    focusAfterChange(button);
    const place = rules.indexOf(rule) + step;
    const ruleIds = rules.filter((other) => other !== rule).map(({ id }) => id);
    ruleIds.splice(place, 0, rule.id);
    ordering.mutate(
      { ruleIds },
      {
        onSuccess: () =>
          setAnnouncement(`${rule.name} is now number ${place + 1} of ${rules.length}.`),
      },
    );
  }

  async function confirmDelete(rule: ReviewRule) {
    await deleteRule(rule.id);
    focusAfterChange(listRef.current);
    showToast(`${rule.name} deleted.`);
  }

  return (
    <>
      <p role="status" className="visually-hidden">
        {announcement}
      </p>
      {ordering.isError && (
        <div className={styles.refusal}>
          <Alert tone="error">{describeRefusal(ordering.error)}</Alert>
        </div>
      )}
      <ol
        className={styles.rules}
        aria-label="Rules in the order they are checked"
        ref={listRef}
        tabIndex={-1}
      >
        {shown.map((rule, index) => (
          <li key={rule.id} className={styles.rule}>
            <span className={`${styles.number} ${rule.enabled ? '' : styles.off}`}>
              {index + 1}
            </span>
            <RuleCard
              rule={rule}
              isFirst={index === 0}
              isLast={index === shown.length - 1}
              onMove={(step, button) => move(rule, step, button)}
              onEdit={() => {
                // What was refused before is settled with a new look at the rule.
                ordering.reset();
                onEdit(rule);
              }}
              onDelete={() => setDeleting(rule)}
            />
          </li>
        ))}
        <li className={styles.rule}>
          <span className={`${styles.number} ${styles.off}`}>
            <Flag />
          </span>
          <Card title="If no rule matches">
            <div className={styles.default}>
              <OutcomeLine>{describeOutcome(DEFAULT_OUTCOME)}</OutcomeLine>
              <p className={styles.note}>This always comes last and can&apos;t be changed.</p>
            </div>
          </Card>
        </li>
      </ol>

      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.name}?`}
          confirmLabel="Delete rule"
          busyLabel="Deleting"
          onConfirm={() => confirmDelete(deleting)}
          onClose={() => setDeleting(undefined)}
        >
          <p>
            Applications that are sent to review from now on skip this rule. Nothing changes for
            those it has already decided about. A deleted rule can&apos;t be brought back.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

function inOrder(rules: readonly ReviewRule[], ruleIds: readonly number[]): ReviewRule[] {
  return ruleIds.flatMap((id) => rules.find((rule) => rule.id === id) ?? []);
}
