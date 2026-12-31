import type { ApplicationListItem } from '@heron/shared';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { describeError } from '../../api/errors';
import { Alert } from '../../components/Alert';
import { Card } from '../../components/Card';
import { Loading } from '../../components/Loading';
import { ApplicationName } from '../applications/ApplicationName';
import styles from './ApplicationsCard.module.css';

interface ApplicationsCardProps<Application> {
  title: string;
  /** The page with all of them. */
  allPath: string;
  /** Undefined until they have loaded. */
  applications: readonly Application[] | undefined;
  /** Shown in the card, because the rest of the page works without it. */
  error: Error | null;
  pathOf: (id: number) => string;
  /** What to show at the right of each name. */
  facts: (application: Application) => ReactNode;
  /** Shown when there are none. */
  empty: ReactNode;
}

/** The first few applications of a longer list, each with a link to it. */
export function ApplicationsCard<Application extends ApplicationListItem>({
  title,
  allPath,
  applications,
  error,
  pathOf,
  facts,
  empty,
}: ApplicationsCardProps<Application>) {
  return (
    <Card title={title} actions={<Link to={allPath}>See all</Link>}>
      {!applications && (error ? <Alert tone="error">{describeError(error)}</Alert> : <Loading />)}
      {applications?.length === 0 && empty}
      <ul className={styles.list}>
        {applications?.map((application) => (
          <li key={application.id}>
            <Link to={pathOf(application.id)} className={styles.link}>
              <ApplicationName application={application} />
              <span className={styles.facts}>{facts(application)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
