import { formatMoney, previewRuleSchema, type RulePreview } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { ScanSearch } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { describeError } from '../../api/errors';
import { previewRuleMutation } from '../../api/rules';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { StateChip } from '../../components/StateChip';
import { describeTotal } from '../applications/describeTotal';
import { applicationPath } from '../applications/listAddress';
import styles from './RulePreviewSection.module.css';
import { toRuleBody, type RuleValues } from './ruleValues';

/** Shows which applications the conditions would find, before anyone saves the rule. */
export function RulePreviewSection({ values }: { values: RuleValues }) {
  const preview = useMutation(previewRuleMutation);
  const [refusedFor, setRefusedFor] = useState<string>();
  const { matchMode, conditions } = toRuleBody(values);
  const parsed = previewRuleSchema.safeParse({ matchMode, conditions });
  // A result only says something about the conditions that it was asked for.
  const current = JSON.stringify({ matchMode, conditions });
  const isAboutThese = JSON.stringify(preview.variables) === JSON.stringify(parsed.data);

  function show() {
    if (parsed.success) preview.mutate(parsed.data);
    else setRefusedFor(current);
  }

  return (
    <section className={styles.section} aria-label="Preview">
      <div className={styles.start}>
        <Button
          variant="secondary"
          size="small"
          icon={ScanSearch}
          isBusy={preview.isPending}
          busyLabel="Looking"
          onClick={show}
        >
          Preview matches
        </Button>
        <span className={styles.hint}>Try the conditions before you save. Nothing changes.</span>
      </div>
      {refusedFor === current && <Alert tone="error">Complete every condition first.</Alert>}
      {isAboutThese && preview.isError && (
        <Alert tone="error">{describeError(preview.error)}</Alert>
      )}
      <div role="status">{isAboutThese && preview.data && <Matches preview={preview.data} />}</div>
    </section>
  );
}

function Matches({ preview: { total, undecided, examples } }: { preview: RulePreview }) {
  if (total.count === 0) return <p>No application fits these conditions today.</p>;

  return (
    <div className={styles.matches}>
      <p>
        <strong>{describeTotal(total)}</strong> {total.count === 1 ? 'fits' : 'fit'} these
        conditions. {describeUndecided(undecided)}
      </p>
      <ul className={styles.examples} aria-label="Newest matches">
        {examples.map(({ id, projectTitle, applicantName, amountRequestedMinor, round, state }) => (
          <li key={id} className={styles.example}>
            {/* In a new tab, because the rule isn't saved yet. */}
            <Link to={applicationPath(id)} target="_blank" className={styles.title}>
              {projectTitle ?? `Application ${id}`}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </Link>
            <StateChip state={state} />
            <span className={styles.detail}>
              {[
                applicantName,
                amountRequestedMinor !== null && formatMoney(amountRequestedMinor, round.currency),
              ]
                .filter(Boolean)
                .join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Rules are only asked when an application is sent to review, so the others stay as they are. */
function describeUndecided({ count, isExact }: RulePreview['undecided']): string {
  if (count === 0) return 'All of them were sent to review before, so nothing changes for them.';
  const number = `${count.toLocaleString('en-GB')}${isExact ? '' : '+'}`;
  return `${number} of them ${count === 1 ? "hasn't" : "haven't"} been sent to review yet. Rules higher in the list are asked first.`;
}
