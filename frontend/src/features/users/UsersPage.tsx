import type { User } from '@heron/shared';
import { useQuery } from '@tanstack/react-query';
import { UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { usersQuery } from '../../api/users';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { PageHeader } from '../../components/PageHeader';
import { PersonLabel } from '../../components/PersonLabel';
import { ROLE_LABELS } from '../../lib/labels';
import { useCurrentUser } from '../auth/currentUser';
import { EditUserDrawer } from './EditUserDrawer';
import { NewUserDrawer } from './NewUserDrawer';

/** Everyone in the organisation. Admins add people here, and change what they can do. */
export function UsersPage() {
  const currentUser = useCurrentUser();
  const { data: users } = useQuery(usersQuery);
  const [opened, setOpened] = useState<User | 'new'>();
  const close = () => setOpened(undefined);

  const columns: Column<User>[] = [
    {
      header: 'Name',
      cell: ({ id, name }) => (
        <PersonLabel name={name} detail={id === currentUser.id ? 'You' : undefined} />
      ),
    },
    { header: 'Email', cell: ({ email }) => email },
    { header: 'Role', cell: ({ role }) => ROLE_LABELS[role] },
    {
      header: 'Status',
      cell: ({ deactivatedAt }) =>
        deactivatedAt === null ? <Chip tone="green">Active</Chip> : <Chip>Deactivated</Chip>,
    },
  ];

  return (
    <>
      <PageHeader
        title="Users"
        description="Open someone to change their role or whether they can sign in."
        actions={
          <Button icon={UserPlus} onClick={() => setOpened('new')}>
            New user
          </Button>
        }
      />
      <DataTable
        label="Users"
        columns={columns}
        rows={users}
        rowKey={({ id }) => id}
        onOpenRow={setOpened}
        empty={<EmptyState icon={Users}>No users yet. Add the people you work with.</EmptyState>}
      />

      {opened === 'new' && <NewUserDrawer onClose={close} />}
      {opened !== undefined && opened !== 'new' && <EditUserDrawer user={opened} onClose={close} />}
    </>
  );
}
