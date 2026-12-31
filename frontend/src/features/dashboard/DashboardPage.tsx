import { Building2, Clock, Coins, Globe, IdCard, Mail } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '../../components/Card';
import { DescriptionList } from '../../components/DescriptionList';
import { PageHeader } from '../../components/PageHeader';
import { formatTimeAndDate, hourOfDay } from '../../lib/dates';
import { ROLE_LABELS } from '../../lib/labels';
import { useNow } from '../../lib/useNow';
import { can, useCurrentUser } from '../auth/currentUser';
import { ApplicationNumbers } from './ApplicationNumbers';
import { ApplicationsToReview } from './ApplicationsToReview';
import { greetingAt } from './greeting';
import styles from './DashboardPage.module.css';
import { LatestApplications } from './LatestApplications';
import { ReviewNumbers } from './ReviewNumbers';

/** The first page after signing in: the numbers, what to do next, and how this person is set up. */
export function DashboardPage() {
  const user = useCurrentUser();
  const { organisation } = user;
  const now = useNow();
  const hasOtherClock = organisation.timezone !== user.timezone;

  return (
    <>
      <PageHeader
        title={`${greetingAt(hourOfDay(now, user.timezone))}, ${user.name}`}
        tabTitle="Dashboard"
        description={`It is ${formatTimeAndDate(now, user.timezone)} in your timezone.`}
      />
      <div className={styles.sections}>
        {can(user, 'applications.view_all') && <ApplicationNumbers />}
        {can(user, 'reviews.take') && <ReviewNumbers />}
        {can(user, 'reviews.take') && <ApplicationsToReview />}
        {can(user, 'applications.view_all') && <LatestApplications />}
        <div className={styles.facts}>
          <Card title="Your account">
            <DescriptionList
              items={[
                { icon: IdCard, label: 'Role', value: ROLE_LABELS[user.role] },
                { icon: Mail, label: 'Email', value: user.email },
                {
                  icon: Globe,
                  label: 'Your timezone',
                  value: (
                    <>
                      {user.timezone} <Link to="/profile">Change</Link>
                    </>
                  ),
                },
              ]}
            />
          </Card>
          <Card title="Your organisation">
            <DescriptionList
              items={[
                { icon: Building2, label: 'Name', value: organisation.name },
                { icon: Coins, label: 'Currency', value: organisation.currency },
                ...(hasOtherClock
                  ? [
                      {
                        icon: Clock,
                        label: 'Organisation time',
                        value: `${formatTimeAndDate(now, organisation.timezone)}, ${organisation.timezone}`,
                      },
                    ]
                  : []),
              ]}
            />
            {hasOtherClock && (
              <p className={styles.note}>
                Funding rounds close by this clock, which isn&apos;t the same as yours.
              </p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
