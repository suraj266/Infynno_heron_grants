import { useMemo } from 'react';
import { formatTimeAndDate } from '../lib/dates';
import { timezoneRegions } from '../lib/timezones';
import { useNow } from '../lib/useNow';
import type { TextControlProps } from './Field';
import { SelectField } from './SelectField';

interface TimezoneFieldProps extends TextControlProps {
  /** The timezone in use now. It can always be chosen, also if this browser doesn't list it. */
  current: string;
}

/** A choice of timezone. It shows the time in the chosen one, so that a mistake is easy to spot. */
export function TimezoneField({ current, hint, ...select }: TimezoneFieldProps) {
  const now = useNow();
  const regions = useMemo(() => timezoneRegions(current), [current]);

  return (
    <SelectField
      {...select}
      hint={
        <>
          {select.value}: {formatTimeAndDate(now, select.value)}
          {hint !== undefined && (
            <>
              <br />
              {hint}
            </>
          )}
        </>
      }
    >
      {regions.map(({ name, timezones }) => (
        <optgroup key={name} label={name}>
          {timezones.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </optgroup>
      ))}
    </SelectField>
  );
}
