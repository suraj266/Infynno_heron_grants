import { useQuery } from '@tanstack/react-query';
import { settingsQuery } from '../../api/settings';
import { Loading } from '../../components/Loading';
import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { useCurrentUser } from '../auth/currentUser';
import { SettingsForm } from './SettingsForm';

/** What applies to the whole organisation. */
export function SettingsPage() {
  const { organisation } = useCurrentUser();
  const { data: settings } = useQuery(settingsQuery);

  return (
    <>
      <PageHeader
        title="Settings"
        description={`These apply to everyone in ${organisation.name}.`}
      />
      <Panel
        title="Time and money"
        description="Rounds close, and reports count their days, in the organisation's timezone. Other times are shown to each person in their own, which they choose on their Profile page."
      >
        {settings ? <SettingsForm settings={settings} /> : <Loading />}
      </Panel>
    </>
  );
}
