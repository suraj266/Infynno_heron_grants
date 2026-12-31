import type { ApplicationDetail, ReviewPreparation } from '@heron/shared';
import { CircleDashed } from 'lucide-react';
import { useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { SectionLabel } from '../../components/SectionLabel';
import { AcceptLateDialog } from './AcceptLateDialog';
import styles from './ReviewPreparations.module.css';

/** The preparations that are done in the edit form. */
export type EditPreparation = Exclude<ReviewPreparation, 'accept_late'>;

interface PreparationTexts {
  /** What keeps the application from going to review. */
  obstacle: string;
  /** The button that leads to the solution. */
  solution: string;
}

const TEXTS: Readonly<Record<ReviewPreparation, PreparationTexts>> = {
  link_applicant: { obstacle: "It isn't linked to an applicant yet.", solution: 'Link applicant' },
  enter_amount: { obstacle: 'The amount requested is missing.', solution: 'Enter amount' },
  choose_programme: { obstacle: 'The programme is missing.', solution: 'Choose programme' },
  accept_late: {
    obstacle: 'It came in late, so an Admin has to accept it first.',
    solution: 'Accept…',
  },
};

interface ReviewPreparationsProps {
  application: ApplicationDetail;
  /** Opens the edit form at the field for this preparation. */
  onEdit: (preparation: EditPreparation) => void;
  /** Called when the button that had focus is gone, because what it was for is done. */
  onFocusLost: () => void;
}

/** What is still missing before an application can go to review, each with the way to do it. */
export function ReviewPreparations({ application, onEdit, onFocusLost }: ReviewPreparationsProps) {
  const { beforeReview, actions, assignedOfficer } = application;
  const titleId = useId();
  const [isAccepting, setIsAccepting] = useState(false);

  function solve(preparation: ReviewPreparation) {
    if (preparation === 'accept_late') setIsAccepting(true);
    else onEdit(preparation);
  }

  /** The dialog gives focus back to its button first, which is about to go away as well. */
  function finishAccepting() {
    flushSync(() => setIsAccepting(false));
    onFocusLost();
  }

  // Someone else can accept a late application while the dialog for it is open. The dialog then
  // stays, to say so and to keep the reason that was typed.
  if (beforeReview.length === 0 && !isAccepting) return null;
  return (
    <Card>
      <section className={styles.preparations} aria-labelledby={titleId}>
        <SectionLabel as="h3" id={titleId}>
          Before it can go to review
        </SectionLabel>
        <ul className={styles.list}>
          {beforeReview.map((preparation) => {
            const { obstacle, solution } = TEXTS[preparation];
            return (
              <li key={preparation} className={styles.item}>
                <CircleDashed className={styles.icon} />
                <span className={styles.obstacle}>{obstacle}</span>
                {actions.includes(preparation === 'accept_late' ? 'accept_late' : 'edit') && (
                  <Button variant="secondary" size="small" onClick={() => solve(preparation)}>
                    {solution}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        {!actions.includes('edit') && assignedOfficer && (
          <p className={styles.explanation}>
            {assignedOfficer.name} is responsible for this application. Only they or an Admin can
            change it.
          </p>
        )}
      </section>
      {isAccepting && (
        <AcceptLateDialog
          application={application}
          onClose={beforeReview.length > 0 ? () => setIsAccepting(false) : finishAccepting}
          onDone={finishAccepting}
        />
      )}
    </Card>
  );
}
