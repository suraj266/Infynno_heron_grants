import { Building2, Clock, Coins, Globe, IdCard, Mail } from 'lucide-react';
import { Link } from 'react-router';
import { Card } from '../../components/Card';
import { DescriptionList } from '../../components/DescriptionList';
import { PageHeader } from '../../components/PageHeader';
import { formatTimeAndDate, hourOfDay } from '../../lib/dates';
import { ROLE_LABELS } from '../../lib/labels';
import { useNow } from '../../lib/useNow';
import { can, useCurrentUser } from '../auth/currentUser';
import { ApplicationsToReview } from './ApplicationsToReview';
import { greetingAt } from './greeting';
import styles from './HomePage.module.css';
import { LatestApplications } from './LatestApplications';
import { QuickLinks } from './QuickLinks';

/** The first page after signing in: where to go next, and how this person is set up here. */
export function HomePage() {
  const user = useCurrentUser();
  const { organisation } = user;
  const now = useNow();
  const hasOtherClock = organisation.timezone !== user.timezone;

  return (
    <>
      <PageHeader
        title={`${greetingAt(hourOfDay(now, user.timezone))}, ${user.name}`}
        tabTitle="Home"
        description={`It is ${formatTimeAndDate(now, user.timezone)} in your timezone.`}
      />
      <div className={styles.sections}>
        <QuickLinks />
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
