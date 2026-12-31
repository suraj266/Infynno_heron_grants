import type { Applicant } from '@heron/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button } from '../../components/Button';
import { PageHeader } from '../../components/PageHeader';
import { SearchField } from '../../components/SearchField';
import styles from './ApplicantsPage.module.css';
import { ApplicantsTable } from './ApplicantsTable';
import { EditApplicantDrawer } from './EditApplicantDrawer';
import { NewApplicantDrawer } from './NewApplicantDrawer';

/** The organisations that apply for grants. Their bank accounts are entered here too. */
export function ApplicantsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') ?? '';
  const [opened, setOpened] = useState<Applicant | 'new'>();
  const close = () => setOpened(undefined);

  return (
    <>
      <PageHeader
        title="Applicants"
        description="The organisations that apply for your grants."
        actions={
          <Button icon={Plus} onClick={() => setOpened('new')}>
            New applicant
          </Button>
        }
      />
      <div className={styles.search}>
        <SearchField
          label="Search applicants by name"
          placeholder="Search by name"
          value={search}
          onSearch={(text) =>
            setSearchParams(text === '' ? {} : { search: text }, { replace: true })
          }
        />
      </div>
      <ApplicantsTable search={search} onOpen={setOpened} />

      {opened === 'new' && <NewApplicantDrawer onAdded={setOpened} onClose={close} />}
      {opened !== undefined && opened !== 'new' && (
        <EditApplicantDrawer applicant={opened} onClose={close} />
      )}
    </>
  );
}
