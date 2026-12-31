import type { Round } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, Plus } from 'lucide-react';
import { useState } from 'react';
import { roundsQuery } from '../../api/rounds';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { PageHeader } from '../../components/PageHeader';
import { can, useCurrentUser } from '../auth/currentUser';
import { EditRoundDrawer } from './EditRoundDrawer';
import { NewRoundDrawer } from './NewRoundDrawer';
import { RoundCard } from './RoundCard';
import styles from './RoundsPage.module.css';

/** The funding rounds, with their closing times and budgets. Admins add and change them here. */
export function RoundsPage() {
  const user = useCurrentUser();
  const canManage = can(user, 'rounds.manage');
  const { data: rounds } = useQuery(roundsQuery);
  const [opened, setOpened] = useState<Round | 'new'>();
  const close = () => setOpened(undefined);

  return (
    <>
      <PageHeader
        title="Rounds"
        description={`Closing times are by the clock in ${user.organisation.timezone}.`}
        actions={
          canManage && (
            <Button icon={Plus} onClick={() => setOpened('new')}>
              New round
            </Button>
          )
        }
      />

      {rounds === undefined && <Loading />}
      {rounds?.length === 0 && (
        <EmptyState icon={CalendarRange}>
          {canManage
            ? 'No funding rounds yet. Every application belongs to one, so start by adding a round.'
            : 'No funding rounds yet. An Admin in your organisation can add one.'}
        </EmptyState>
      )}
      {rounds !== undefined && rounds.length > 0 && (
        <ul className={styles.rounds}>
          {rounds.map((round) => (
            <li key={round.id}>
              <RoundCard round={round} onEdit={canManage ? () => setOpened(round) : undefined} />
            </li>
          ))}
        </ul>
      )}

      {opened === 'new' && <NewRoundDrawer onClose={close} />}
      {opened !== undefined && opened !== 'new' && (
        <EditRoundDrawer round={opened} onClose={close} />
      )}
    </>
  );
}
