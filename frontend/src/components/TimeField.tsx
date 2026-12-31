import type { ComponentProps } from 'react';
import { TextField } from './TextField';

type TimeFieldProps = Omit<ComponentProps<typeof TextField>, 'type' | 'prefix' | 'placeholder'>;

/** A time of day such as "17:00", in the browser's own control. */
export function TimeField(props: TimeFieldProps) {
  return <TextField {...props} type="time" />;
}
