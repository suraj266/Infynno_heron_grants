import {
  createExportSchema,
  formatMoney,
  type ApplicationListItem,
  type ApplicationSort,
} from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Download, Files, FileSpreadsheet, SearchX } from 'lucide-react';
import { useNavigate, useOutlet } from 'react-router';
import { applicationsQuery } from '../../api/applications';
import { describeError } from '../../api/errors';
import { createExportMutation } from '../../api/exports';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ButtonLink } from '../../components/ButtonLink';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { LateBadge } from '../../components/LateBadge';
import { PageHeader } from '../../components/PageHeader';
import { Pager } from '../../components/Pager';
import { PersonLabel } from '../../components/PersonLabel';
import { PriorityBadge } from '../../components/PriorityBadge';
import { ProgrammeChip } from '../../components/ProgrammeChip';
import { StateChip } from '../../components/StateChip';
import { formatDateTime } from '../../lib/dates';
import { can, useCurrentUser } from '../auth/currentUser';
import { ApplicationFilters } from './ApplicationFilters';
import { ApplicationName } from './ApplicationName';
import styles from './ApplicationsPage.module.css';
import { describeTotal } from './describeTotal';
import {
  applicationPath,
  EXPORTS_PATH,
  FILTERS,
  useListLocation,
  useListPages,
  useListView,
} from './listAddress';
import { UploadLink } from './UploadLink';

const NO_FILTERS = Object.fromEntries(FILTERS.map((name) => [name, '']));

/** All applications, with filters. One of them, or the upload, can be open in a drawer on top. */
export function ApplicationsPage() {
  const user = useCurrentUser();
  const { search, state } = useListLocation();
  const navigate = useNavigate();
  const { view, isFiltered, change } = useListView();
  const { data: list, isPlaceholderData } = useQuery(applicationsQuery(view));
  const { showPrevious, showNext } = useListPages(view, list?.nextCursor);
  const exporting = useMutation(createExportMutation);
  const drawer = useOutlet();

  const isNarrowed = isFiltered || view.cursor !== undefined;
  const showAll = () => change(NO_FILTERS);
  const exportsAddress = `${EXPORTS_PATH}${search}`;

  function startExport() {
    // The filters and the order, but not the page: a file has all of them.
    const input = createExportSchema.parse(view);
    exporting.mutate(input, { onSuccess: () => void navigate(exportsAddress, { state }) });
  }

  return (
    <>
      <PageHeader
        title="Applications"
        actions={
          can(user, 'applications.export') && (
            <>
              <ButtonLink variant="quiet" icon={FileSpreadsheet} to={exportsAddress} state={state}>
                Exports
              </ButtonLink>
              <Button
                variant="secondary"
                icon={Download}
                isBusy={exporting.isPending}
                onClick={startExport}
              >
                Export CSV
              </Button>
            </>
          )
        }
        isBehindDrawer={drawer !== null}
      />
      {exporting.isError && (
        <div className={styles.problem}>
          <Alert tone="error">{describeError(exporting.error)}</Alert>
        </div>
      )}
      <ApplicationFilters
        view={view}
        onChange={change}
        onClear={isFiltered ? showAll : undefined}
      />
      <DataTable
        label="Applications"
        columns={columnsFor(user.timezone)}
        rows={list?.items}
        rowKey={({ id }) => id}
        rowLink={({ id }) => `${applicationPath(id)}${search}`}
        rowLinkState={state}
        sort={{ key: view.sort, direction: view.direction }}
        onSort={({ key, direction }) => change({ sort: key, direction })}
        isUpdating={isPlaceholderData}
        empty={isNarrowed ? <NoMatches onShowAll={showAll} /> : <NoApplications />}
      />
      <Pager
        total={list && describeTotal(list.total)}
        onPrevious={showPrevious}
        onNext={showNext}
      />
      {drawer}
    </>
  );
}

function NoMatches({ onShowAll }: { onShowAll: () => void }) {
  return (
    <EmptyState
      icon={SearchX}
      action={
        <Button variant="secondary" onClick={onShowAll}>
          Show all applications
        </Button>
      }
    >
      No applications match these filters.
    </EmptyState>
  );
}

function NoApplications() {
  return (
    <EmptyState icon={Files} action={<UploadLink />}>
      No applications yet. Upload the first PDF, and its values are read for you.
    </EmptyState>
  );
}

/** The columns, with times by this person's clock. */
function columnsFor(timezone: string): Column<ApplicationListItem, ApplicationSort>[] {
  return [
    {
      header: 'Application',
      cell: (application) => (
        <span className={styles.stack}>
          <ApplicationName application={application} />
          {application.programme && <ProgrammeChip programme={application.programme} />}
        </span>
      ),
    },
    {
      header: 'State',
      cell: ({ state, priority }) => (
        <span className={styles.stack}>
          <StateChip state={state} />
          {priority && <PriorityBadge priority={priority} />}
        </span>
      ),
    },
    { header: 'Round', cell: ({ round }) => round.name },
    {
      header: 'Amount',
      align: 'end',
      sortKey: 'amount',
      cell: ({ amountRequestedMinor, round }) =>
        amountRequestedMinor !== null && formatMoney(amountRequestedMinor, round.currency),
    },
    {
      header: 'Received',
      sortKey: 'received',
      cell: ({ receivedAt, isLate }) => (
        <span className={`${styles.stack} ${styles.moment}`}>
          {formatDateTime(receivedAt, timezone)}
          {isLate && <LateBadge />}
        </span>
      ),
    },
    {
      header: 'Last change',
      sortKey: 'updated',
      cell: ({ updatedAt }) => (
        <span className={styles.moment}>{formatDateTime(updatedAt, timezone)}</span>
      ),
    },
    {
      header: 'Officer',
      cell: ({ assignedOfficer }) =>
        assignedOfficer ? (
          <span className={styles.person}>
            <PersonLabel name={assignedOfficer.name} />
          </span>
        ) : (
          <span className={styles.nobody}>Nobody yet</span>
        ),
    },
    { header: 'Score', align: 'end', sortKey: 'score', cell: ({ finalScore }) => finalScore },
  ];
}
