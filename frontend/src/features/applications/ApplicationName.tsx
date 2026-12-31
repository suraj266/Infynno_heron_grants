import { isBeingRead, type ApplicationListItem } from '@heron/shared';
import { ProcessingChip } from '../../components/ProcessingChip';
import styles from './ApplicationName.module.css';

interface ApplicationNameProps {
  application: Pick<
    ApplicationListItem,
    'id' | 'applicantName' | 'projectTitle' | 'processingStatus'
  >;
}

/** What tells an application apart in a list: who applies, its number, and for what. */
export function ApplicationName({ application }: ApplicationNameProps) {
  const { id, applicantName, projectTitle, processingStatus } = application;
  const nameless = isBeingRead(processingStatus) ? 'New application' : 'Applicant not known';
  return (
    <span className={styles.box}>
      <span className={styles.name}>{applicantName ?? nameless}</span>
      <span className={styles.detail}>
        #{id}
        {projectTitle && ` · ${projectTitle}`}
      </span>
      {processingStatus !== 'done' && <ProcessingChip status={processingStatus} />}
    </span>
  );
}
