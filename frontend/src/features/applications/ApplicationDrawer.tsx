import type { ApplicationDetail } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useParams } from 'react-router';
import { applicationQuery } from '../../api/applications';
import { ApiError } from '../../api/errors';
import { Drawer } from '../../components/Drawer';
import { LateBadge } from '../../components/LateBadge';
import { Loading } from '../../components/Loading';
import { LoadingFailed } from '../../components/LoadingFailed';
import { ProcessingChip } from '../../components/ProcessingChip';
import { StateChip } from '../../components/StateChip';
import { Tabs, type Tab } from '../../components/Tabs';
import { usePageTitle } from '../../lib/usePageTitle';
import { CommentsTab } from '../comments/CommentsTab';
import { Viewers } from '../live/Viewers';
import { ReviewsTab } from '../reviews/ReviewsTab';
import { ApplicationActions } from './ApplicationActions';
import styles from './ApplicationDrawer.module.css';
import { ApplicationFacts } from './ApplicationFacts';
import { ApplicationMissing } from './ApplicationMissing';
import { Decisions } from './Decisions';
import { DocumentTab } from './DocumentTab';
import { EditForm } from './EditForm';
import { HistoryTab } from './HistoryTab';
import { useCloseDrawer } from './listAddress';
import { ReviewPreparations, type EditPreparation } from './ReviewPreparations';
import { ValuesTab } from './ValuesTab';

/** One application with everything there is to see and do, at an address that can be shared. */
export function ApplicationDrawer() {
  const { applicationId } = useParams();
  // Which one, because the drawer stays open when the back button leads to another application.
  const [editedId, setEditedId] = useState<number>();
  const closeDrawer = useCloseDrawer();
  const { data, error, refetch } = useQuery({
    ...applicationQuery(Number(applicationId)),
    // Shown in the drawer, so that the list behind it stays usable.
    throwOnError: false,
  });
  // People can lose access to what they have open, such as when others take the last review place.
  const isMissing = error instanceof ApiError && error.status === 404;
  const application = isMissing ? undefined : data;

  const title = application?.projectTitle ?? application?.document.filename ?? 'Application';
  usePageTitle(title);
  const isEditing = application !== undefined && application.id === editedId;

  return (
    // One drawer for all of it. Another one for what has loaded would slide in again.
    <Drawer title={title} size={isEditing ? 'full' : 'wide'} onClose={closeDrawer}>
      {application && (
        <OpenApplication
          key={application.id}
          application={application}
          isEditing={isEditing}
          onEditingChange={(starts) => setEditedId(starts ? application.id : undefined)}
        />
      )}
      {!application && !error && <Loading />}
      {isMissing && <ApplicationMissing wasOpen={data !== undefined} />}
      {!application && error && !isMissing && (
        <LoadingFailed error={error} onRetry={() => void refetch()} />
      )}
    </Drawer>
  );
}

/** Where in the edit form each preparation is done. */
const FIELDS: Readonly<Record<EditPreparation, string>> = {
  link_applicant: '[role="combobox"]',
  enter_amount: '[name="amountRequestedMinor"]',
  choose_programme: '[name="programme"]',
};

interface OpenApplicationProps {
  application: ApplicationDetail;
  isEditing: boolean;
  onEditingChange: (isEditing: boolean) => void;
}

function OpenApplication({ application, isEditing, onEditingChange }: OpenApplicationProps) {
  const { state, isLate, processingStatus, actions } = application;
  const contentRef = useRef<HTMLDivElement>(null);
  const focusContent = () => contentRef.current?.focus();

  // The one thing a Reviewer comes here for is behind this tab.
  const isWaitingForReview = actions.includes('take_review') || actions.includes('submit_review');

  /** The button that was pressed goes away with this, so focus needs a new place. */
  function showForm(isShown: boolean, startAt?: EditPreparation) {
    flushSync(() => onEditingChange(isShown));
    const field = startAt && contentRef.current?.querySelector<HTMLElement>(FIELDS[startAt]);
    if (field) field.focus();
    else focusContent();
  }

  return (
    <>
      <div className={styles.status}>
        <div className={styles.chips}>
          <StateChip state={state} />
          {isLate && <LateBadge />}
          {processingStatus !== 'done' && <ProcessingChip status={processingStatus} />}
        </div>
        <Viewers applicationId={application.id} />
      </div>
      <div
        ref={contentRef}
        role="group"
        aria-label={isEditing ? 'Edit values' : 'Details'}
        tabIndex={-1}
      >
        {isEditing ? (
          <EditForm application={application} onDone={() => showForm(false)} />
        ) : (
          <>
            <ApplicationActions
              application={application}
              onEdit={() => showForm(true)}
              onFocusLost={focusContent}
            />
            <div className={styles.overview}>
              <ReviewPreparations
                application={application}
                onEdit={(preparation) => showForm(true, preparation)}
                onFocusLost={focusContent}
              />
              <ApplicationFacts application={application} />
              <Decisions application={application} />
              <Tabs
                label="Parts of the application"
                tabs={tabsFor(application)}
                startId={isWaitingForReview ? 'reviews' : undefined}
              />
            </div>
          </>
        )}
      </div>
    </>
  );
}

/** The parts of an application of which one is shown at a time. */
function tabsFor(application: ApplicationDetail): Tab[] {
  const details: Tab = {
    id: 'details',
    label: 'Details',
    content: <ValuesTab application={application} />,
  };
  const reviews: Tab = {
    id: 'reviews',
    label: 'Reviews',
    content: application.reviewPlan && (
      <ReviewsTab application={application} reviewPlan={application.reviewPlan} />
    ),
  };
  const others: Tab[] = [
    {
      id: 'comments',
      label: 'Comments',
      content: <CommentsTab applicationId={application.id} />,
    },
    {
      id: 'document',
      label: 'Document',
      content: <DocumentTab application={application} />,
    },
    {
      id: 'history',
      label: 'History',
      content: <HistoryTab applicationId={application.id} />,
    },
  ];
  // Before then, nothing about reviews has been decided.
  return application.reviewPlan ? [details, reviews, ...others] : [details, ...others];
}
