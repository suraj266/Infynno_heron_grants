import { PageHeader } from '../../components/PageHeader';
import { Panel } from '../../components/Panel';
import { PasswordForm } from './PasswordForm';
import { TimezoneForm } from './TimezoneForm';

/** Where people change their own settings. */
export function ProfilePage() {
  return (
    <>
      <PageHeader title="Profile" />
      <Panel title="Timezone" description="Times across Heron Grants are shown in this timezone.">
        <TimezoneForm />
      </Panel>
      <Panel
        title="Password"
        description="A long phrase that only you know is easier to remember, and harder to guess, than a short password with symbols."
      >
        <PasswordForm />
      </Panel>
    </>
  );
}
