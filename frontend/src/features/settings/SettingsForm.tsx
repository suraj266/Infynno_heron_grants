import {
  CURRENCIES,
  CURRENCY_SYMBOLS,
  updateSettingsSchema,
  type OrganisationSettings,
} from '@heron/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { settingsQuery, updateSettingsMutation } from '../../api/settings';
import { Form } from '../../components/Form';
import { SelectField } from '../../components/SelectField';
import { TimeField } from '../../components/TimeField';
import { TimezoneField } from '../../components/TimezoneField';
import { useVersionedForm } from '../../components/useVersionedForm';

/** "British Pound" for "GBP". People who know the name don't always know the code. */
const CURRENCY_NAMES = new Intl.DisplayNames('en-GB', { type: 'currency' });

/** Changes the organisation's settings, saying at each one what a change does. */
export function SettingsForm({ settings }: { settings: OrganisationSettings }) {
  const client = useQueryClient();
  const { mutateAsync: updateSettings } = useMutation(updateSettingsMutation);
  const form = useVersionedForm({
    record: settings,
    toValues,
    schema: updateSettingsSchema,
    onSubmit: updateSettings,
    loadLatest: () => client.fetchQuery(settingsQuery),
    successMessage: 'Settings saved.',
  });

  return (
    <Form form={form} submitLabel="Save settings" busyLabel="Saving">
      <TimezoneField
        label="Timezone"
        hint="Open rounds keep their closing time on the clock: 17:00 stays 17:00, but in the new timezone. Closed rounds don't change."
        current={settings.timezone}
        {...form.field('timezone')}
      />
      <SelectField
        label="Currency"
        hint="Used for new rounds only. Existing rounds keep theirs. After a change, check the amounts in your review rules, because they are not converted."
        {...form.field('currency')}
      >
        {CURRENCIES.map((currency) => (
          <option key={currency} value={currency}>
            {currency} ({CURRENCY_SYMBOLS[currency]}) – {CURRENCY_NAMES.of(currency)}
          </option>
        ))}
      </SelectField>
      <TimeField
        label="Default closing time"
        hint="Filled in when someone adds a round. Existing rounds keep theirs."
        {...form.field('defaultClosingTime')}
      />
    </Form>
  );
}

function toValues({ timezone, currency, defaultClosingTime }: OrganisationSettings) {
  return { timezone, currency, defaultClosingTime };
}
