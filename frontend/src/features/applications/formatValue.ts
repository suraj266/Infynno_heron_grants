import {
  type ApplicationField,
  type ApplicationValues,
  formatMoney,
  PROGRAMME_LABELS,
} from '@heron/shared';
import { formatDay } from '../../lib/dates';

type Formats = {
  [Field in ApplicationField]: (
    value: NonNullable<ApplicationValues[Field]>,
    currency: string,
  ) => string;
};

const asItIs = (text: string) => text;

const FORMATS: Formats = {
  applicantName: asItIs,
  charityNumber: asItIs,
  projectTitle: asItIs,
  amountRequestedMinor: formatMoney,
  projectStartDate: formatDay,
  durationMonths: formatMonths,
  contactEmail: asItIs,
  programme: (programme) => PROGRAMME_LABELS[programme],
};

/** How long a project takes, such as "12 months". */
export function formatMonths(months: number): string {
  return months === 1 ? '1 month' : `${months} months`;
}

/** One value of an application as people read it, or null if there is none. */
export function formatValue<Field extends ApplicationField>(
  field: Field,
  value: ApplicationValues[Field],
  currency: string,
): string | null {
  return value === null ? null : FORMATS[field](value, currency);
}
