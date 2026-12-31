import type { ComponentProps } from 'react';
import { TextField } from './TextField';

type DateFieldProps = Omit<ComponentProps<typeof TextField>, 'type' | 'prefix' | 'placeholder'>;

/**
 * A day, such as "2027-01-31". The browser's own control, so everyone sees the calendar and the
 * order of day and month that they are used to. The value is empty until the day is complete.
 *
 * With `min`, the calendar doesn't offer earlier days. They can still be typed, so the form's schema
 * has to refuse them too.
 */
export function DateField(props: DateFieldProps) {
  return <TextField {...props} type="date" />;
}
