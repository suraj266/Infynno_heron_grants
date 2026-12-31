import type { ApiKey } from '@heron/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { KeyRound, Plus } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { apiKeysQuery, revokeApiKeyMutation } from '../../api/apiKeys';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type Column } from '../../components/DataTable';
import { EmptyState } from '../../components/EmptyState';
import { PageHeader } from '../../components/PageHeader';
import { useToast } from '../../components/toastContext';
import { formatDate, formatDateTime } from '../../lib/dates';
import { API_KEY_ACCESS_LABELS } from '../../lib/labels';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { useCurrentUser } from '../auth/currentUser';
import styles from './ApiKeysPage.module.css';
import { NewApiKeyDrawer } from './NewApiKeyDrawer';

/** The keys with which partner systems use the public API. Admins make and revoke them here. */
export function ApiKeysPage() {
  const { timezone } = useCurrentUser();
  const { data: apiKeys } = useQuery(apiKeysQuery);
  const { mutateAsync: revokeApiKey } = useMutation(revokeApiKeyMutation);
  const showToast = useToast();
  const [isAdding, setIsAdding] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey>();
  const listRef = useRef<HTMLDivElement>(null);
  const focusAfterChange = useFocusAfterChange(String(revoking?.id));

  async function revoke({ id, name }: ApiKey) {
    await revokeApiKey(id);
    focusAfterChange(listRef.current);
    showToast(`The key of ${name} is revoked.`);
  }

  const columns: Column<ApiKey>[] = [
    {
      header: 'Key',
      cell: ({ name, prefix }) => (
        <TwoLines main={<strong>{name}</strong>} detail={<code>{prefix}...</code>} />
      ),
    },
    { header: 'Access', cell: ({ access }) => API_KEY_ACCESS_LABELS[access] },
    {
      header: 'Created',
      cell: ({ createdAt, createdBy }) => (
        <TwoLines main={formatDate(createdAt, timezone)} detail={`by ${createdBy}`} />
      ),
    },
    {
      header: 'Last used',
      cell: ({ lastUsedAt }) =>
        lastUsedAt === null ? 'Never' : formatDateTime(lastUsedAt, timezone),
    },
    {
      header: 'Status',
      cell: ({ revokedAt }) =>
        revokedAt === null ? (
          <Chip tone="green">Active</Chip>
        ) : (
          <Chip>Revoked on {formatDate(revokedAt, timezone)}</Chip>
        ),
    },
    {
      header: 'Actions',
      cell: (apiKey) =>
        apiKey.revokedAt === null && (
          <Button
            variant="secondary"
            size="small"
            aria-label={`Revoke the key of ${apiKey.name}`}
            onClick={() => setRevoking(apiKey)}
          >
            Revoke
          </Button>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="API keys"
        description="Partner systems use a key to read applications, send new ones and record payments. The history shows what each key did."
        actions={
          <Button icon={Plus} onClick={() => setIsAdding(true)}>
            New key
          </Button>
        }
      />
      <div ref={listRef} role="group" aria-label="All API keys" tabIndex={-1}>
        <DataTable
          label="API keys"
          columns={columns}
          rows={apiKeys}
          rowKey={({ id }) => id}
          empty={
            <EmptyState icon={KeyRound}>
              No keys yet. Make one for each system that needs access.
            </EmptyState>
          }
        />
      </div>

      {isAdding && <NewApiKeyDrawer onClose={() => setIsAdding(false)} />}
      {revoking && (
        <ConfirmDialog
          title={`Revoke the key of ${revoking.name}?`}
          confirmLabel="Revoke key"
          busyLabel="Revoking"
          onConfirm={() => revoke(revoking)}
          onClose={() => setRevoking(undefined)}
        >
          <p>
            Every system that uses it loses access at once. A revoked key can&apos;t be brought
            back, but you can make a new one.
          </p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** Two values in one column, because a table with a column for each is too wide for most screens. */
function TwoLines({ main, detail }: { main: ReactNode; detail: ReactNode }) {
  return (
    <>
      <span className={styles.main}>{main}</span>
      <span className={styles.detail}>{detail}</span>
    </>
  );
}
