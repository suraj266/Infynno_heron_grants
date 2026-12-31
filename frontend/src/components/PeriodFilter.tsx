import { useState } from 'react';
import { DateField } from './DateField';

interface DayFilterProps {
  label: string;
  name: string;
  day: string | undefined;
  /** Gets an empty text when the day is taken away. */
  onChange: (day: string) => void;
}

interface PeriodFilterProps {
  from: DayFilterProps;
  to: DayFilterProps;
}

/** The first and last day to filter by. Either can be left empty. */
export function PeriodFilter({ from, to }: PeriodFilterProps) {
  const isBackwards = from.day !== undefined && to.day !== undefined && to.day < from.day;
  return (
    <>
      <DayFilter {...from} />
      <DayFilter {...to} error={isBackwards ? 'Choose a day after the first one' : undefined} />
    </>
  );
}

/** The year 2027 is typed as 0002, 0020, 0202 and 2027, and browsers report all four as a day. */
const UNFINISHED_YEAR = /^0/;

/** A day to filter by. Waits until its year has been typed in full. */
function DayFilter({ day, onChange, ...field }: DayFilterProps & { error?: string }) {
  // Only counts for the day it was typed over, so another address also empties the field.
  const [draft, setDraft] = useState<{ over: string | undefined; text: string }>();

  function handleChange(text: string) {
    if (UNFINISHED_YEAR.test(text)) setDraft({ over: day, text });
    else {
      setDraft(undefined);
      onChange(text);
    }
  }

  const value = draft && draft.over === day ? draft.text : (day ?? '');
  return <DateField {...field} value={value} onChange={handleChange} />;
}
