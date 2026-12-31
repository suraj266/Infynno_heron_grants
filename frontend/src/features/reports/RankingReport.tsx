import {
  formatMoney,
  type RankedApplication,
  type Ranking,
  type ReportPeriod,
  type Round,
} from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, Trophy } from 'lucide-react';
import { rankingQuery } from '../../api/reports';
import { roundsQuery } from '../../api/rounds';
import { Alert } from '../../components/Alert';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { Pager } from '../../components/Pager';
import { ProgrammeChip } from '../../components/ProgrammeChip';
import { StateChip } from '../../components/StateChip';
import { useCursorPages } from '../../lib/useCursorPages';
import { ApplicationName } from '../applications/ApplicationName';
import { describeTotal } from '../applications/describeTotal';
import { useListLocation } from '../applications/listAddress';
import styles from './RankingReport.module.css';
import { REPORTS_PATH, reportsAddress } from './reportAddress';

interface Selection {
  period: ReportPeriod;
  cursor: string | undefined;
}

interface RankingReportProps extends Selection {
  /** From the address, so it can be missing or belong to no round. */
  roundId: number | undefined;
}

/** The applications of one round by their final score, once a round has been chosen. */
export function RankingReport({ roundId, ...selection }: RankingReportProps) {
  const { data: rounds } = useQuery(roundsQuery);
  if (!rounds) return <Loading />;
  if (rounds.length === 0) {
    return <EmptyState icon={CalendarRange}>There are no funding rounds to rank yet.</EmptyState>;
  }

  const round = rounds.find(({ id }) => id === roundId);
  if (!round) {
    return (
      <EmptyState icon={Trophy}>
        Choose a round to see its applications, the best score first.
      </EmptyState>
    );
  }
  return <RoundRanking round={round} {...selection} />;
}

function RoundRanking({ round, period, cursor }: Selection & { round: Round }) {
  const { search, state } = useListLocation();
  const { data: ranking, isPlaceholderData } = useQuery(
    rankingQuery({ round: round.id, ...period, cursor }),
  );
  const { showPrevious, showNext } = useCursorPages(cursor, ranking?.nextCursor, (page) =>
    reportsAddress({ round: round.id, ...period, cursor: page }),
  );

  return (
    <>
      {ranking !== undefined && ranking.leftOut > 0 && (
        <div className={styles.leftOut}>
          <Alert tone="info">{describeLeftOut(ranking.leftOut)}</Alert>
        </div>
      )}
      <DataTable
        label="Ranking"
        // While another round loads, the rows are still those of the last one.
        columns={columnsFor((ranking?.round ?? round).currency)}
        rows={ranking?.items}
        rowKey={({ id }) => id}
        rowLink={({ id }) => `${REPORTS_PATH}/${id}${search}`}
        rowLinkState={state}
        isUpdating={isPlaceholderData}
        empty={<EmptyState icon={Trophy}>{explainEmpty(ranking, period)}</EmptyState>}
      />
      <Pager
        total={ranking && describeTotal({ count: ranking.total, isExact: true })}
        onPrevious={showPrevious}
        onNext={showNext}
      />
    </>
  );
}

function describeLeftOut(count: number): string {
  return count === 1
    ? '1 application is left out, because you have a conflict of interest with its applicant. It keeps its rank.'
    : `${count.toLocaleString('en-GB')} applications are left out, because you have a conflict of interest with their applicants. They keep their ranks.`;
}

function explainEmpty(ranking: Ranking | undefined, { from, to }: ReportPeriod): string {
  if (ranking && ranking.total > 0) return 'There is nothing to show on this page.';
  return from === undefined && to === undefined
    ? 'No application in this round has a final score yet. It gets one with its last review.'
    : 'No application that was received in this period has a final score.';
}

function columnsFor(currency: string): Column<RankedApplication>[] {
  const amount = (minor: number | null) => minor !== null && formatMoney(minor, currency);
  return [
    {
      header: 'Rank and application',
      cell: ({ rank, ...application }) => (
        <span className={styles.ranked}>
          <span className={styles.rank}>{rank}</span>
          {/* Reviews only start after the PDF has been read. */}
          <ApplicationName application={{ ...application, processingStatus: 'done' }} />
        </span>
      ),
    },
    { header: 'State', cell: ({ state }) => <StateChip state={state} /> },
    {
      header: 'Programme',
      cell: ({ programme }) => programme && <ProgrammeChip programme={programme} />,
    },
    { header: 'Score', align: 'end', cell: ({ finalScore }) => finalScore },
    { header: 'Reviews', align: 'end', cell: ({ reviews }) => reviews },
    {
      header: 'Requested',
      align: 'end',
      cell: ({ amountRequestedMinor }) => amount(amountRequestedMinor),
    },
    { header: 'Awarded', align: 'end', cell: ({ awardedMinor }) => amount(awardedMinor) },
  ];
}
